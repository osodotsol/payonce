// payonce/agent: one payment for each tool call, a cap for each run, and a person or a rule that approves.

import { describe, expect, it, vi } from "vitest";
import { PaymentRefused, agentPaymentKey, createAgentPayments, type AgentPayment } from "../src/agent.js";
import { State } from "../src/model.js";
import { KeyConflict } from "../src/store.js";
import { InvalidPayment } from "../src/tx.js";
import { PAYEE, Proc, STORES, World } from "./support/world.js";
import { Killed } from "./support/fake-rpc.js";

const call = (over: Partial<AgentPayment> = {}): AgentPayment => ({ runId: "run-1", toolCallId: "call-1", to: PAYEE, asset: "native", amount: "2", ...over });

describe.each(STORES)("agent payments on %s", (kind) => {
  function setup(over: Partial<Parameters<typeof createAgentPayments>[0]> = {}, proc?: Proc, w = new World("classic", kind)) {
    const approve = vi.fn((_: AgentPayment): boolean | Promise<boolean> => true);
    const agent = createAgentPayments({ payonce: w.start(proc), store: w.store, spendCapPerRun: { native: "5" }, approve, ...over });
    return { w, agent, approve };
  }

  it("a repeated tool call pays once, asks once and counts once", async () => {
    const { w, agent, approve } = setup();
    const results = [await agent.pay(call()), await agent.pay(call()), await agent.pay(call())];
    expect(new Set(results.map((r) => r.evidence?.txHash)).size).toBe(1);
    expect([w.sent(), approve.mock.calls.length]).toEqual([1, 1]);
    expect(await agent.pay(call({ toolCallId: "call-2", amount: "3" }))).toMatchObject({ state: State.CONFIRMED }); // exactly the rest of the cap
  });

  it("the same call delivered several times at once pays once, asks once and counts once", async () => {
    const approve = vi.fn(async () => (await Promise.resolve(), true));
    const { w, agent } = setup({ approve });
    const results = await Promise.all([agent.pay(call()), agent.pay(call()), agent.pay(call())]);
    expect(results.every((r) => r.state === State.CONFIRMED)).toBe(true);
    expect([w.sent(), approve.mock.calls.length]).toEqual([1, 1]);
    expect(await agent.pay(call({ toolCallId: "call-2", amount: "3" }))).toMatchObject({ state: State.CONFIRMED });
  });

  it("goes on after a crash in the middle: the retried call finds the first payment", async () => {
    const w = new World("classic", kind);
    await expect(setup({}, new Proc().killAt("after:rpc.send"), w).agent.pay(call())).rejects.toThrow(Killed);
    await w.start().resume();
    const { agent, approve } = setup({}, undefined, w);
    expect(await agent.pay(call())).toMatchObject({ state: State.CONFIRMED });
    expect([w.sent(), approve.mock.calls.length]).toEqual([1, 0]);
  });

  it("the same call with other details is a KeyConflict, and nothing is sent", async () => {
    const { w, agent } = setup();
    await agent.pay(call());
    await expect(agent.pay(call({ amount: "1" }))).rejects.toThrow(KeyConflict);
    expect(w.sent()).toBe(1);
  });

  it("stops a run at its cap, across a restart, and leaves other runs alone", async () => {
    const { w, agent } = setup();
    await agent.pay(call({ amount: "4" }));
    const { agent: restarted } = setup({}, undefined, w);
    await expect(restarted.pay(call({ toolCallId: "call-2", amount: "1.0000001" }))).rejects.toMatchObject({ name: "PaymentRefused", why: "overCap" });
    expect(await restarted.pay(call({ runId: "run-2", amount: "5" }))).toMatchObject({ state: State.CONFIRMED });
    expect(w.sent()).toBe(2);
  });

  it("calls at the same time cannot pass the cap together", async () => {
    const { w, agent } = setup();
    const results = await Promise.allSettled(["a", "b", "c", "d"].map((toolCallId) => agent.pay(call({ toolCallId }))));
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(2); // 2 + 2 of 5
    expect(w.sent()).toBe(2);
  });

  it.each([[false], [undefined], ["yes"], [1]])("sends nothing if approve answers %s, and may be asked again", async (answer) => {
    const approve = vi.fn(async () => answer as boolean);
    const { w, agent } = setup({ approve });
    await expect(agent.pay(call())).rejects.toBeInstanceOf(PaymentRefused);
    expect([w.sent(), agent.status(call())]).toEqual([0, null]);
    approve.mockResolvedValue(true);
    expect(await agent.pay(call({ amount: "5" }))).toMatchObject({ state: State.CONFIRMED }); // the refusal used up nothing
  });

  it("sends nothing if approve breaks", async () => {
    const { w, agent } = setup({ approve: () => { throw new Error("nobody there"); } });
    await expect(agent.pay(call())).rejects.toThrow("nobody there");
    expect(w.sent()).toBe(0);
  });

  it("refuses mistakes of the model before it asks anybody or counts anything", async () => {
    const { w, agent, approve } = setup();
    for (const bad of [{ to: "GNOPE" }, { amount: "-1" }, { amount: "1e3" }, { runId: "" }, { toolCallId: " " }, { toolCallId: undefined as unknown as string }]) {
      await expect(agent.pay(call(bad))).rejects.toThrow(InvalidPayment);
    }
    await expect(agent.pay(call({ asset: "USDC:GA" }))).rejects.toMatchObject({ why: "overCap" }); // an asset without a cap
    await expect(agent.pay(call({ amount: "6" }))).rejects.toMatchObject({ why: "overCap" });
    expect([w.sent(), approve.mock.calls.length]).toEqual([0, 0]);
    expect(await agent.pay(call({ amount: "5" }))).toMatchObject({ state: State.CONFIRMED });
  });

  it("pays what was approved, even if the caller changes the object meanwhile", async () => {
    const mine = call();
    const { agent } = setup({ approve: (p) => { p.amount = "5"; mine.amount = "5"; return true; } });
    await agent.pay(mine);
    expect(agent.status(call())).toMatchObject({ amount: "2", state: State.CONFIRMED });
  });
});

it("no two pairs of IDs share a payment ID", () => {
  const pairs = [["a", "b:c"], ["a:b", "c"], ["a\",\"b", "c"], ["a", "b\",\"c"]] as const;
  expect(new Set(pairs.map(([runId, toolCallId]) => agentPaymentKey({ runId, toolCallId }))).size).toBe(pairs.length);
});
