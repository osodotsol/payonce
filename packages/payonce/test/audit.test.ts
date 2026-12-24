// The ledger audit, on real testnet records: every operation of the M2b live runs, as Horizon lists them.

import { createServer } from "node:http";
import { readFileSync, readdirSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { Networks } from "@stellar/stellar-sdk";
import { describe, expect, it } from "vitest";
import { intentKey, keyToHex } from "../src/index.js";

const ROOT = new URL("../../../", import.meta.url);
/* eslint-disable @typescript-eslint/no-explicit-any -- plain JavaScript modules and recorded JSON */
const { audit, auditLines, auditOperations, isClean, readOperations }: any = await import(/* @vite-ignore */ new URL("chaos/audit/audit.mjs", ROOT).href);
const json = (path: string): any => JSON.parse(readFileSync(new URL(path, ROOT), "utf8"));
/* eslint-enable */

const records: Record<string, unknown>[] = json("docs/proof/horizon-operations-m2b.json").records;
const liveReport = (name: string) =>
  json(`docs/proof/live/${readdirSync(new URL("docs/proof/live/", ROOT)).find((f) => f.startsWith(name) && f.endsWith(".json"))}`);
const crash = liveReport("crash-recovery");
const race = liveReport("race-receipt");
const { payer, payee } = crash;
const NAMESPACE = `${Networks.TESTNET}|payonce`;
const decimal = (stroops: string) => `0.${stroops.padStart(7, "0")}`;

/** The ten payments of the crash run, as a runner would have listed them. */
const manifest = () => ({
  runId: "crash-recovery", network: "testnet", payers: [payer], keyNamespace: NAMESPACE, receiptContract: crash.receiptContract,
  expected: (crash.observations["payments counted on Horizon"] as { payment: string; stroops: string }[]).map((p) => ({
    businessKey: `crash:${p.payment}:${crash.startedAt}`, recipient: payee, amount: decimal(p.stroops), asset: "native",
    mode: p.payment.split(" ")[0] as string, group: p.payment.split(" ")[0] as string,
  })),
});
/** The expiry and fault runs use the same small amounts, so look only at the crash run's ledgers. */
const [from, to] = [crash.transactions[0].ledger, crash.transactions.at(-1).ledger];
const duringCrashRun = records.filter((o) => {
  const { ledger } = o.transaction as { ledger: number };
  return ledger >= from && ledger <= to;
});
const run = (m: object, ops: object[]) => auditOperations(m, new Map([[payer, ops]]));

describe("ledger audit on real testnet records", () => {
  it("finds each of the ten crash-run payments exactly once, with the hashes the run reported", () => {
    const result = run(manifest(), duringCrashRun);
    expect(result.summary).toEqual({ expected: 10, paidOnce: 10, paidMoreThanOnce: 0, extraPayments: 0, missing: 0, unexpected: 0, failedTransactions: 0 });
    expect(isClean(result.summary)).toBe(true);
    expect(result.groups).toMatchObject({ classic: { paidOnce: 5 }, receipt: { paidOnce: 5 } });
    const reported = (crash.transactions as { hash: string }[]).map((t) => t.hash).sort();
    expect(result.rows.flatMap((r: { payments: { hash: string }[] }) => r.payments.map((p) => p.hash)).sort()).toEqual(reported);
    expect(result.rows[0].payments[0].link).toBe(`https://stellar.expert/explorer/testnet/tx/${result.rows[0].payments[0].hash}`);
  });

  it("derives the on-chain key from the business key like the library does, without importing it", () => {
    const row = run(manifest(), duringCrashRun).rows.at(-1);
    expect(row).toMatchObject({ mode: "receipt", tiedBy: "payment key", onChainKey: keyToHex(intentKey(NAMESPACE, row.businessKey)) });
  });

  it("lists a blocked duplicate as a failed transaction, not as a payment", () => {
    const { payment } = race.observations["race 2, both transactions valid"];
    const result = run({ ...manifest(), expected: [{ businessKey: payment.key, recipient: payee, amount: payment.amount, asset: "native", mode: "receipt" }] }, records);
    expect(result.summary).toMatchObject({ paidOnce: 1, failedTransactions: 1 });
    const blocked = race.observations["the blocked duplicate"];
    expect(result.failed).toMatchObject([{ hash: blocked.hash, businessKey: payment.key, feeCharged: blocked.feeCharged }]);
  });

  it("reports a second landing as a duplicate, with both hashes", () => {
    for (const pick of [0, -1]) {
      const twice = { ...(duringCrashRun.at(pick) as object), transaction_hash: "f".repeat(64) };
      const result = run(manifest(), [...duringCrashRun, twice]);
      expect(result.summary).toMatchObject({ paidOnce: 9, paidMoreThanOnce: 1, extraPayments: 1 });
      expect(isClean(result.summary)).toBe(false);
      const lines = auditLines(result).join("\n");
      expect(lines).toContain("PAID 2 TIMES");
      expect(lines).toContain("f".repeat(64));
    }
  });

  it("reports a missing payment", () => {
    const result = run(manifest(), duringCrashRun.slice(1));
    expect(result.summary).toMatchObject({ paidOnce: 9, missing: 1 });
    expect(auditLines(result).join("\n")).toMatch(/MISSING {2}crash:classic F07/);
  });

  it("a failed payment never counts as paid", () => {
    const [first, ...rest] = duringCrashRun;
    const result = run(manifest(), [{ ...first, transaction_successful: false }, ...rest]);
    expect(result.summary).toMatchObject({ missing: 1, failedTransactions: 1 });
  });

  it("reports payments that match nothing", () => {
    const [first, ...rest] = duringCrashRun;
    const wrongAmount = run(manifest(), [{ ...first, amount: "5.0000000" }, ...rest]);
    expect(wrongAmount.summary).toMatchObject({ missing: 1, unexpected: 1 });

    // The right key in receipt mode, but not the agreed amount.
    const last = duringCrashRun.at(-1) as { asset_balance_changes: object[] };
    const wrongKeyDetails = run(manifest(), [...duringCrashRun.slice(0, -1), { ...last, asset_balance_changes: last.asset_balance_changes.map((c) => ({ ...c, amount: "9.0000000" })) }]);
    expect(wrongKeyDetails.unexpected).toMatchObject([{ why: expect.stringMatching(/paid with other details/) }]);

    const stranger = { ...first, to: "GSTRANGER", transaction_hash: "e".repeat(64) };
    expect(run(manifest(), [...duringCrashRun, stranger])).toMatchObject({ summary: { unexpected: 0 }, outside: [{ recipient: "GSTRANGER" }] });
    expect(run({ ...manifest(), complete: true }, [...duringCrashRun, stranger]).summary.unexpected).toBe(1);
  });

  it("adds up what each recipient received", () => {
    const m = { ...manifest(), expected: manifest().expected.map((e) => ({ ...e, group: undefined })) };
    expect(run(m, duringCrashRun).recipients).toEqual([{ group: "all", recipient: payee, expected: 10, received: 10 }]);
  });

  it("says that classic payments carry no business key", () => {
    expect(auditLines(run(manifest(), duringCrashRun)).at(-1)).toMatch(/carry no business key/);
  });
});

describe("audit manifest", () => {
  const change = (patch: object) => ({ ...manifest(), ...patch });
  const [entry] = manifest().expected;
  it.each([
    [null, /not a JSON object/],
    [change({ network: "mainnet" }), /testnet/],
    [change({ payers: [] }), /payers/],
    [change({ expected: [] }), /expected/],
    [change({ expected: [{ ...entry, recipient: "" }] }), /recipient/],
    [change({ expected: [{ ...entry, mode: "fast" }] }), /mode/],
    [change({ expected: [{ ...entry, amount: "-1" }] }), /amount/],
    [change({ payers: [payer, payee] }), /which payer/],
    [change({ expected: [{ ...entry, payer: "GOTHER" }] }), /not in payers/],
    [change({ keyNamespace: undefined }), /keyNamespace/],
    [change({ expected: [entry, { ...entry, businessKey: "another" }] }), /cannot be told apart/],
  ])("refuses one that could not give a sure answer (%#)", (value, message) => {
    expect(() => run(value as object, [])).toThrow(message);
  });

  it("never treats records it did not read as missing payments", () => {
    expect(() => auditOperations(manifest(), new Map())).toThrow(/no records were read/);
  });
});

describe("reading Horizon", () => {
  async function horizon(handler: (url: string, n: number) => { status?: number; body?: unknown }) {
    let n = 0;
    const server = createServer((req, res) => {
      const { status = 200, body = {} } = handler(req.url as string, ++n);
      res.writeHead(status).end(JSON.stringify(body));
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, count: () => n, stop: () => (server.closeAllConnections(), server.close()) };
  }
  const page = (list: object[]) => ({ body: { _embedded: { records: list } } });

  it("follows pages to the end and repeats reads that fail", async () => {
    const all = Array.from({ length: 401 }, (_, i) => ({ paging_token: String(i + 1) }));
    const h = await horizon((url, n) => {
      if (n === 2) return { status: 429 };
      const cursor = Number(new URL(url, "http://x").searchParams.get("cursor"));
      return page(all.slice(cursor, cursor + 200));
    });
    expect(await readOperations(h.url, "G", { pauseMs: 1 })).toEqual(all);
    expect(h.count()).toBe(4);
    h.stop();
  });

  it("gives an error, not an empty answer, when Horizon stays down or does not know the payer", async () => {
    const down = await horizon(() => ({ status: 503 }));
    await expect(readOperations(down.url, "G", { pauseMs: 1, tries: 3 })).rejects.toThrow(/503/);
    expect(down.count()).toBe(3);
    down.stop();
    const unknown = await horizon(() => ({ status: 404 }));
    await expect(readOperations(unknown.url, "G", { pauseMs: 1 })).rejects.toThrow(/does not know the payer/);
    unknown.stop();
  });

  it("stops when Horizon repeats a page, instead of reading for ever", async () => {
    const same = Array.from({ length: 200 }, () => ({ paging_token: "0" }));
    const h = await horizon(() => page(same));
    await expect(readOperations(h.url, "G", { pauseMs: 1 })).rejects.toThrow(/same page/);
    h.stop();
  });

  it("refuses a Horizon that is not on testnet", async () => {
    const h = await horizon(() => ({ body: { network_passphrase: Networks.PUBLIC } }));
    await expect(audit(manifest(), { horizonUrl: h.url })).rejects.toThrow(/not on testnet/);
    h.stop();
  });
});

describe("hostile input", () => {
  it("prints no control characters, and loses no group, whatever its name", () => {
    const [first] = manifest().expected;
    const lines = auditLines(run({ ...manifest(), expected: [{ ...first, businessKey: "never\u001b[2J paid", amount: "0.5", group: "__proto__" }, { ...first, group: "b" }] }, duringCrashRun));
    expect(lines.join("\n")).toContain("MISSING  never?[2J paid");
    // eslint-disable-next-line no-control-regex -- looks for exactly these
    expect(lines.join("")).not.toMatch(/[\u0000-\u001f]/);
    expect(lines.some((l: string) => l.startsWith("__proto__"))).toBe(true);
  });
  it("does not take a call to another contract, or to another function, for a payment", () => {
    const elsewhere = run({ ...manifest(), receiptContract: "CAQFTSBPK3NMPCA3YLL2TVM6OKFSDQ6TJWAHMYVZVT5LELXRMTAQ4OKB" }, duringCrashRun);
    expect(elsewhere.groups).toMatchObject({ classic: { paidOnce: 5 }, receipt: { paidOnce: 0, missing: 5 } });
    expect(elsewhere.unexpected).toHaveLength(5);
    const renamed = duringCrashRun.map((o) => ({ ...o, parameters: (o.parameters as { value: string }[] | undefined)?.map((p, i) => (i === 1 ? { value: "AAAADwAAAANwYXgA" } : p)) }));
    expect(run(manifest(), renamed).groups.receipt).toMatchObject({ missing: 5 });
  });
  it("refuses a payer that is not an address, and a transaction without a hash", () => {
    expect(() => run({ ...manifest(), payers: ["../accounts/x?"] }, [])).toThrow(/every payer must be an account address/);
    expect(() => run(manifest(), [{ ...duringCrashRun[0], transaction_hash: ")[x](http://evil" }])).toThrow(/without a transaction hash/);
  });
});
