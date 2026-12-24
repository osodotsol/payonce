// The naive baseline must really have the bug it stands for, and only that bug.

import { Keypair, Networks, type Transaction } from "@stellar/stellar-sdk";
import { describe, expect, it } from "vitest";
import { MemoryStore, createPayOnce } from "../src/index.js";
import { FakeRpc, type Fault } from "./support/fake-rpc.js";

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- plain JavaScript module
const { createNaiveSender, LABEL, MAX_TRIES }: any = await import(/* @vite-ignore */ new URL("../../../chaos/naive/naive-sender.mjs", import.meta.url).href);

const keypair = Keypair.random();
const signer = { publicKey: keypair.publicKey(), sign: (tx: Transaction) => (tx.sign(keypair), tx) };
const payment = { key: "k", to: Keypair.random().publicKey(), amount: "1" };

/** Ledgers close while the sender waits, as they would in real time. */
function world() {
  const fake = new FakeRpc();
  const done = new Set<string>();
  const sender = createNaiveSender({ rpc: fake, signer, networkPassphrase: Networks.TESTNET, done, sleep: async () => void fake.advance(1) });
  const paid = () => fake.history().filter((t) => t.status === "SUCCESS").length;
  return { fake, done, sender, paid };
}
const lost: Fault = { kind: "timeout", delivered: true };

describe("naive baseline", () => {
  it("is labelled for what it is", () => {
    expect(LABEL).toBe("deliberately naive example, not any named project's code");
  });

  it("pays once when nothing goes wrong, and never again for a payment it saw land", async () => {
    const { sender, paid } = world();
    expect(await sender.pay(payment)).toEqual({ key: "k", state: "PAID", tries: 1 });
    expect(await sender.pay(payment)).toEqual({ key: "k", state: "PAID", tries: 0 });
    expect(paid()).toBe(1);
  });

  it("PAYS TWICE when a reply is lost after the payment got through", async () => {
    const { fake, sender, paid } = world();
    fake.script("send", lost);
    expect(await sender.pay(payment)).toEqual({ key: "k", state: "PAID", tries: 2 });
    expect(paid()).toBe(2);
  });

  it.each<[string, Fault]>([
    ["a 503", { kind: "http5xx", delivered: true }],
    ["TRY_AGAIN_LATER", { kind: "reply", status: "TRY_AGAIN_LATER", delivered: true }],
    ["ERROR", { kind: "reply", status: "ERROR", delivered: true }],
  ])("pays twice when the answer to a payment that got through is %s", async (_name, fault) => {
    const { fake, sender, paid } = world();
    fake.script("send", fault);
    await sender.pay(payment);
    expect(paid()).toBe(2);
  });

  it("can pay up to three times, and then says it gave up", async () => {
    const { fake, sender, paid } = world();
    fake.script("send", lost, lost, lost);
    expect(await sender.pay(payment)).toEqual({ key: "k", state: "GAVE_UP", tries: MAX_TRIES });
    fake.advance(1);
    expect(paid()).toBe(3);
  });

  it("pays once when the lost message never got through: the retry was right that time", async () => {
    const { fake, sender, paid } = world();
    fake.script("send", { kind: "timeout", delivered: false });
    await sender.pay(payment);
    expect(paid()).toBe(1);
  });

  it("is not helped or hurt by failing reads", async () => {
    const { fake, sender, paid } = world();
    fake.script("accountSequence", lost, lost).script("getTx", lost, lost);
    expect(await sender.pay(payment)).toMatchObject({ state: "PAID", tries: 1 });
    expect(paid()).toBe(1);
  });

  it("PayOnce pays once through the same faults", async () => {
    for (const faults of [[lost], [lost, lost, lost]]) {
      const fake = new FakeRpc().script("send", ...faults);
      const engine = createPayOnce({ rpc: fake, networkPassphrase: Networks.TESTNET, store: new MemoryStore(), signer, mode: "classic", sleep: async () => void fake.advance(1) });
      expect(await engine.pay({ ...payment, asset: "native" })).toMatchObject({ state: "CONFIRMED" });
      expect(fake.history()).toHaveLength(1);
    }
  });
});
