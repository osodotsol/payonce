// "payonce check-account": possible duplicates in an account's history, from Horizon alone.

import { readFileSync } from "node:fs";
import { Address, Keypair, Networks, StrKey, xdr } from "@stellar/stellar-sdk";
import { afterEach, describe, expect, it } from "vitest";
import { CheckAccountInput, checkAccount, checkAccountLines, type AccountCheck } from "../src/check-account.js";
import { run } from "../src/cli/run.js";
import { paymentRecord, startPretendHorizon, type Operation, type PaymentFixture } from "./support/pretend-horizon.js";

const ROOT = new URL("../../../", import.meta.url);
const ME = Keypair.random().publicKey();
const [ANNA, BEN] = [Keypair.random().publicKey(), Keypair.random().publicKey()] as [string, string];
const USDC = `USDC:${BEN}`;

const open: { stop: () => Promise<unknown> }[] = [];
afterEach(async () => {
  await Promise.all(open.splice(0).map((h) => h.stop()));
});
async function horizon(history: Map<string, Operation[]>, passphrase?: string) {
  const h = await startPretendHorizon(history, passphrase);
  open.push(h);
  return h;
}
const sent = (...payments: PaymentFixture[]) => payments.map((p) => paymentRecord(ME, p));
async function check(operations: Operation[], options: Parameters<typeof checkAccount>[1] = {}) {
  const { url } = await horizon(new Map([[ME, operations]]));
  return checkAccount(ME, { horizonUrl: url, pauseMs: 1, ...options });
}
const why = (r: AccountCheck) => r.possibleDuplicates.map((d) => [d.strength, d.reasons.map((x) => x.why).join("+"), d.count]);

/** The same amount to the same person on the first of each month, without a memo. */
const salary = (over: Partial<PaymentFixture> = {}) => sent(...Array.from({ length: 6 }, (_, i) => ({ to: ANNA, at: `2026-0${i + 4}-01T09:00:00Z`, amount: "2500.0000000", asset: USDC, ...over })));

describe("possible duplicates", () => {
  it("a recurring salary is weak, with every payment listed, and the output says that it may be right", async () => {
    const operations = salary();
    const r = await check(operations);
    expect(r.summary).toEqual({ strong: 0, weak: 1, extraPayments: 5 });
    expect(r.possibleDuplicates[0]).toMatchObject({ strength: "weak", recipient: ANNA, asset: USDC, amount: "2500", count: 6, reasons: [{ why: "details" }] });
    expect(r.possibleDuplicates[0]?.payments.map((p) => [p.hash, p.at])).toEqual(operations.map((o) => [o.transaction_hash, o.created_at]));
    expect(checkAccountLines(r).join("\n")).toMatch(/Recurring payments, such as a salary.*not a verdict/);
  });

  it("a salary with another memo each month stays weak; one paid again two minutes later is strong, and says which ones", async () => {
    expect(why(await check(salary().map((o, i) => ({ ...o, transaction: { memo_type: "text", memo: `month ${i}`, ledger: i } }))))).toEqual([["weak", "details", 6]]);
    const again = [...salary(), ...sent({ to: ANNA, at: "2026-09-01T09:02:00Z", amount: "2500.0000000", asset: USDC })];
    const r = await check(again);
    expect(why(r)).toEqual([["strong", "window", 7]]);
    expect(r.possibleDuplicates[0]?.reasons[0]?.hashes).toEqual(again.slice(-2).map((o) => o.transaction_hash));
  });

  it("the window is 10 minutes, its end included, and can be changed", async () => {
    const at = (time: string) => sent({ to: ANNA, at: "2026-12-01T10:00:00Z" }, { to: ANNA, at: time });
    expect(why(await check(at("2026-12-01T10:10:00Z")))).toEqual([["strong", "window", 2]]);
    expect(why(await check(at("2026-12-01T10:10:01Z")))).toEqual([["weak", "details", 2]]);
    expect(why(await check(at("2026-12-01T10:59:00Z"), { windowMinutes: 60 }))).toEqual([["strong", "window", 2]]);
  });

  it("the same memo is strong however far apart, and only for the payments that share it", async () => {
    const operations = sent({ to: ANNA, at: "2026-10-01T00:00:00Z", memo: "inv-7" }, { to: ANNA, at: "2026-11-01T00:00:00Z", memo: "inv-8" }, { to: ANNA, at: "2026-12-01T00:00:00Z", memo: "inv-7" });
    const r = await check(operations);
    expect(why(r)).toEqual([["strong", "memo", 3]]);
    expect(r.possibleDuplicates[0]?.reasons[0]?.hashes).toEqual([operations[0]?.transaction_hash, operations[2]?.transaction_hash]);
    expect(JSON.stringify(r)).not.toContain("inv-7"); // a memo is free text by somebody else: never repeated
  });

  it("the same PayOnce receipt key is strong, through whichever contract it was paid", async () => {
    const value = (v: xdr.ScVal) => ({ value: v.toXdr("base64") });
    const pay = (contract: number, key: number, at: string) => {
      const [op] = sent({ to: ANNA, at });
      const address = new Address(StrKey.encodeContract(new Uint8Array(32).fill(contract))).toScVal();
      return {
        ...op, type: "invoke_host_function", from: undefined, to: undefined, amount: undefined,
        asset_balance_changes: [{ type: "transfer", asset_type: "native", from: ME, to: ANNA, amount: "1.0000000" }],
        parameters: [value(address), value(xdr.ScVal.scvSymbol("pay")), value(xdr.ScVal.scvBytes(new Uint8Array(32).fill(key)))],
      } as Operation;
    };
    expect(why(await check([pay(1, 7, "2026-10-01T00:00:00Z"), pay(2, 7, "2026-12-01T00:00:00Z")]))).toEqual([["strong", "receiptKey", 2]]);
    expect(why(await check([pay(1, 7, "2026-10-01T00:00:00Z"), pay(1, 8, "2026-12-01T00:00:00Z")]))).toEqual([["weak", "details", 2]]);
  });

  it("keeps apart what differs in recipient, amount, asset or muxed address, and leaves out what is no payment to somebody", async () => {
    const at = "2026-12-01T10:00:00Z";
    const r = await check([
      ...sent({ to: ANNA, at }, { to: BEN, at }, { to: ANNA, at, amount: "100.0000001" }, { to: ANNA, at, asset: USDC }),
      ...sent({ to: ANNA, at, over: { to_muxed: "MA1" } }, { to: ANNA, at, over: { to_muxed: "MA2" } }),
      ...sent({ to: ANNA, at, ok: false }, { to: ANNA, at, ok: false }, { to: ME, at }, { to: ME, at }),
      ...[1, 2].map(() => ({ ...paymentRecord(ANNA, { to: ME, at }) })), // received, not sent
    ]);
    expect([r.payments, r.possibleDuplicates]).toEqual([6, []]);
    expect(checkAccountLines(r)).toContain("no possible duplicates found");
  });

  it("puts strong before weak", async () => {
    const r = await check([...salary(), ...sent({ to: BEN, at: "2026-12-01T10:00:00Z" }, { to: BEN, at: "2026-12-01T10:01:00Z" })]);
    expect(why(r)).toEqual([["strong", "window", 2], ["weak", "details", 6]]);
  });
});

describe("reading the account", () => {
  it("keeps to the range, a last day included, and stops reading at its start", async () => {
    const operations = sent(...Array.from({ length: 450 }, (_, i) => ({ to: ANNA, at: new Date(Date.UTC(2026, 0, 1) + i * 86_400_000).toISOString() })));
    const { url, asked } = await horizon(new Map([[ME, operations]]));
    const r = await checkAccount(ME, { horizonUrl: url, from: "2027-01-01", to: "2027-01-31" });
    expect([r.payments, r.complete]).toEqual([31, true]);
    expect(asked.filter((a) => a.includes("operations"))).toHaveLength(1);
    expect(asked.every((a) => a.startsWith("GET "))).toBe(true);
    expect((await checkAccount(ME, { horizonUrl: url })).payments).toBe(450);
  });

  it("says so when it did not read everything", async () => {
    const r = await check(salary(), { maxOperations: 3 });
    expect([r.complete, r.operationsRead, r.payments]).toEqual([false, 3, 3]);
    expect(checkAccountLines(r).join("\n")).toContain("NOT COMPLETE: only the newest 3 operations");
    expect((await check(salary(), { maxOperations: 6 })).complete).toBe(true);
  });

  it("reads mainnet only when told to, and refuses a server of the other network", async () => {
    const history = new Map([[ME, salary()]]);
    const mainnet = await horizon(history, Networks.PUBLIC);
    await expect(checkAccount(ME, { horizonUrl: mainnet.url })).rejects.toThrow("Horizon is not on testnet");
    const r = await checkAccount(ME, { horizonUrl: mainnet.url, network: "mainnet" });
    expect([r.network, r.possibleDuplicates[0]?.payments[0]?.link]).toEqual(["mainnet", expect.stringContaining("/explorer/public/tx/")]);
    const testnet = await horizon(history);
    await expect(checkAccount(ME, { horizonUrl: testnet.url, network: "mainnet" })).rejects.toThrow("Horizon is not on mainnet");
  });

  it("refuses a question that makes no sense before it asks the server", async () => {
    const { url, asked } = await horizon(new Map());
    const bad: [string, object][] = [["GNOPE", {}], [Keypair.random().secret(), {}], [ME, { network: "futurenet" }], [ME, { from: "yesterday" }], [ME, { from: "2026-02-30" }], [ME, { from: "2026-12-02", to: "2026-12-01" }], [ME, { windowMinutes: 0 }], [ME, { windowMinutes: NaN }], [ME, { maxOperations: 1.5 }]];
    for (const [account, options] of bad) await expect(checkAccount(account, { horizonUrl: url, ...options })).rejects.toThrow(CheckAccountInput);
    expect(asked).toEqual([]);
    await expect(checkAccount(ME, { horizonUrl: url })).rejects.toThrow("does not know the account");
  });
});

describe("the command", () => {
  async function cli(...args: string[]) {
    const [out, err]: [string[], string[]] = [[], []];
    const code = await run(["check-account", ...args], { cwd: ".", env: {}, out: (l) => out.push(l), err: (l) => err.push(l) });
    return { code, out: out.join("\n"), err: err.join("\n") };
  }

  it("prints reason, strength, amount, asset, count, dates and every hash, and needs no key", async () => {
    const operations = salary();
    const { url } = await horizon(new Map([[ME, operations]]));
    const { code, out } = await cli(ME, "--horizon-url", url);
    expect(code).toBe(0);
    expect(out).toContain(`WEAK  6 x 2500 ${USDC} to ${ANNA}`);
    for (const o of operations) expect(out).toContain(`${o.created_at}  ${o.transaction_hash}`);
    expect(JSON.parse((await cli(ME, "--json", "--horizon-url", url, "--from", "2026-08-01")).out)).toMatchObject({ payments: 2, from: "2026-08-01T00:00:00.000Z" });
    expect((await cli(ME, "--horizon-url", url, "--window", "60000")).out).toContain("STRONG  6 x");
  });

  it("never calls anything a double payment", async () => {
    const { url } = await horizon(new Map([[ME, [...salary(), ...sent({ to: BEN, at: "2026-12-01T10:00:00Z" }, { to: BEN, at: "2026-12-01T10:01:00Z" })]]]));
    const { out } = await cli(ME, "--horizon-url", url);
    const source = readFileSync(new URL("chaos/audit/check-account.mjs", ROOT), "utf8");
    for (const text of [out, source]) expect(text).not.toMatch(/double[- ]pa(id|y)|paid twice/i);
  });

  it.each([[[]], [[ME, BEN]], [["GNOPE"]], [[ME, "--window", "x"]], [[ME, "--window", ""]], [[ME, "--network", "main"]], [[ME, "--horizon-url", "http://example.com"]], [[ME, "--from", "1 Dec"]], [[Keypair.random().secret()]]])("wrong usage %# exits 2", async (args) => {
    const { code, out } = await cli(...args);
    expect([code, out]).toEqual([2, ""]);
  });
});

describe("the live script, on the recorded chaos run played back by a pretend Horizon", () => {
  /* eslint-disable @typescript-eslint/no-explicit-any -- plain JavaScript modules and recorded JSON */
  const json = (path: string): any => JSON.parse(readFileSync(new URL(path, ROOT), "utf8"));
  const script = (): Promise<any> => import(/* @vite-ignore */ new URL("scripts/live/check-account.mjs", ROOT).href);
  /* eslint-enable */

  /** Every naive payment of the report, on the account that made it, at a time taken from its ledger. */
  async function playedBack() {
    const { SOURCE, scenario } = await script();
    const [report, manifest] = [json(`${SOURCE}.json`), json(`${SOURCE}.manifest.json`)];
    const details = new Map(manifest.expected.map((e: { businessKey: string }) => [e.businessKey, e]));
    const history = new Map<string, Operation[]>();
    const all = report.scenarios.flatMap((s: { runs: { sender: string; transactions: object[] }[] }) => s.runs).filter((r: { sender: string }) => r.sender === "naive").flatMap((r: { transactions: object[] }) => r.transactions) as { payment: string; ledger: number; hash: string }[];
    for (const t of all.sort((a, b) => a.ledger - b.ledger)) {
      const { payer, recipient } = details.get(t.payment) as { payer: string; recipient: string };
      const record = paymentRecord(payer, { to: recipient, amount: "0.0100000", hash: t.hash, at: new Date(Date.UTC(2026, 11, 24) + (t.ledger - 6420000) * 5000).toISOString() });
      history.set(payer, [...(history.get(payer) ?? []), record]);
    }
    return { history, go: async () => {
      const { url } = await horizon(history);
      return scenario({ report, manifest, check: (account: string) => checkAccount(account, { horizonUrl: url, pauseMs: 1 }) });
    } };
  }
  const failed = (data: { checks: { label: string; ok: boolean }[] }) => data.checks.filter((c) => !c.ok).map((c) => c.label.slice(0, 2));

  it("finds what the report lists, and passes every rule", async () => {
    const data = await (await playedBack()).go();
    expect(failed(data)).toEqual([]);
    expect(data.checks).toHaveLength(42);
    expect(data.observations.totals).toMatchObject({ moreThanOnce: 234, extraPayments: 244, strong: 234 });
    expect(data.transactions).toHaveLength(478);
  });

  it("fails if a payment is missing from the ledger, or one more is there", async () => {
    const { history, go } = await playedBack();
    const [account, operations] = [...history][0] as [string, Operation[]];
    const repeated = operations.find((o) => operations.some((p) => p !== o && p.to === o.to)) as Operation;
    history.set(account, operations.filter((o) => o !== repeated));
    expect(failed(await go())).toEqual(expect.arrayContaining(["R2", "R3", "R5"]));
    history.set(account, [...operations, { ...repeated, paging_token: "x", transaction_hash: "f".repeat(64) }]);
    expect(failed(await go())).toEqual(["R2", "R3", "R5"]);
  });
});
