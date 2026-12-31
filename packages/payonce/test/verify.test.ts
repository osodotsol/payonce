// scripts/verify.mjs on a small made-up evidence folder. Horizon is a table in memory: no network.

import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { StrKey } from "@stellar/stellar-sdk";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const ROOT = new URL("../../../", import.meta.url);
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- a plain JavaScript module
const load = (): Promise<any> => import(/* @vite-ignore */ new URL("scripts/verify.mjs", ROOT).href);

type Tx = { hash: string; successful: boolean; ledger: number; source_account: string; paging_token: string; created_at?: string };
const hash = (name: string) => createHash("sha256").update(name).digest("hex");
const sum = (file: string) => createHash("sha256").update(readFileSync(file)).digest("hex");
const REPORT = "reports/chaos-1.json";
const MANIFEST = "reports/chaos-1.manifest.json";
const DEMO = "demo/chaos-0.json";
const LIVE = "live/expiry-1.json";
const KILL = "live/console-kill-1.json";
const LAB = "live/lab-hosted-1.json";
const CHECK = "live/check-account-1.json";
const MCP = "live/mcp-agent-1.json";
const TOKEN = "live/token-kill-1.json";
const SCAN = "live/mainnet-scan-1.json";
const TESTNET = "Test SDF Network ; September 2015";
const RECEIPTS = StrKey.encodeContract(Buffer.alloc(32, 7));
const TUSD = "TUSD:ISSUER";
/** The arguments of pay() as Horizon lists them. The ones in the middle are not looked at. */
const payCall = (key: string, contract = 7) => [Buffer.concat([Buffer.from("0000001200000001", "hex"), Buffer.alloc(32, contract)]), Buffer.from("0000000f0000000370617900", "hex"), Buffer.from([1]), Buffer.from(`0000000d00000020${key}`, "hex")].map((b) => ({ value: b.toString("base64") }));

let dir: string;
let horizon: Map<string, Tx>;
let received: Record<string, object[]>; // what Horizon lists under /accounts/<recipient>/payments
let requests: string[];
let lines: string[];

const path = (rel: string) => join(dir, rel);
const put = (rel: string, data: unknown) => writeFileSync(path(rel), typeof data === "string" ? data : JSON.stringify(data, null, 2));
const land = (name: string, ledger: number, source_account: string, successful = true) =>
  horizon.set(hash(name), { hash: hash(name), successful, ledger, source_account, paging_token: String(horizon.size + 1) });

const FILES = [REPORT, MANIFEST, DEMO, "demo/chaos-0.manifest.json", LIVE, KILL, LAB, CHECK, MCP, TOKEN, SCAN];
function writeSums(files = FILES) {
  put("SHA256SUMS", files.map((f) => `${sum(path(f))}  ${f}\n`).join(""));
}

/** Changes a JSON file and the checksums with it, so that only the later checks can notice. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- report data
function edit(rel: string, change: (data: any) => void) {
  const data = JSON.parse(readFileSync(path(rel), "utf8"));
  change(data);
  put(rel, data);
  writeSums();
}

async function get(url: string) {
  requests.push(url);
  const { pathname, searchParams } = new URL(url);
  if (pathname === "/") return { network_passphrase: "Test SDF Network ; September 2015" };
  const account = /^\/accounts\/(\w+)\/transactions$/.exec(pathname)?.[1];
  if (account) {
    const after = Number(searchParams.get("cursor") ?? 0);
    return { _embedded: { records: [...horizon.values()].filter((t) => t.source_account === account && Number(t.paging_token) > after).slice(0, 200) } };
  }
  const paidBy = /^\/transactions\/(\w+)\/payments$/.exec(pathname)?.[1];
  if (paidBy) return { _embedded: { records: Object.values(received).flat().filter((o) => (o as { transaction_hash: string }).transaction_hash === paidBy) } };
  const recipient = /^\/accounts\/(\w+)\/payments$/.exec(pathname)?.[1];
  if (recipient) return received[recipient] ? { _embedded: { records: received[recipient] } } : null;
  return horizon.get(pathname.split("/").at(-1) as string) ?? null;
}

async function run(options: { offline?: boolean } = {}): Promise<boolean> {
  lines = [];
  const { verify } = await load();
  return verify({ evidenceRoot: dir, get, say: (l: string) => lines.push(l), ...options });
}

async function expectFailure(why: RegExp, options?: { offline?: boolean }) {
  expect(await run(options)).toBe(false);
  expect(lines.at(-1)).toBe("VERIFY FAILED");
  expect(lines.join("\n")).toMatch(why);
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "payonce-verify-test-"));
  mkdirSync(path("reports"));
  mkdirSync(path("demo"));
  mkdirSync(path("live"));
  horizon = new Map();
  requests = [];

  land("setup", 1, "FUNDER");
  land("naive 1", 2, "NAIVE");
  land("naive 2a", 2, "NAIVE");
  land("naive 2b", 3, "NAIVE");
  land("classic 1", 4, "CLASSIC");
  land("classic 2", 5, "CLASSIC");
  land("classic failed", 5, "CLASSIC", false);
  land("live", 6, "LIVE");
  land("demo setup", 6, "FUNDER");
  land("demo 1", 7, "DEMO");

  const paid = (name: string, payment: string, recipient: string, ledger: number, outcome = "paid") => ({ outcome, payment, recipient, ledger, hash: hash(name), feeCharged: "100" });
  put(REPORT, {
    runId: "chaos-1", result: "PASS", startedAt: "2026-12-24T00:00:00Z", finishedAt: "2026-12-24T00:01:00Z",
    setup: [hash("setup")], unexpected: [],
    scenarios: [{ id: "S1", runs: [
      {
        group: "S1 naive", sender: "naive", protected: false, payments: 3,
        audit: { expected: 3, paidOnce: 1, paidMoreThanOnce: 1, extraPayments: 1, missing: 1, unexpected: 0, failedTransactions: 0 },
        recipients: [{ recipient: "R1", received: 1 }, { recipient: "R2", received: 2 }, { recipient: "R3", received: 0 }],
        transactions: [paid("naive 1", "n1", "R1", 2), paid("naive 2a", "n2", "R2", 2, "paid, 1 of 2"), paid("naive 2b", "n2", "R2", 3, "paid, 1 of 2")],
      },
      {
        group: "S1 classic", sender: "classic", protected: true, payments: 2,
        audit: { expected: 2, paidOnce: 2, paidMoreThanOnce: 0, extraPayments: 0, missing: 0, unexpected: 0, failedTransactions: 1 },
        recipients: [{ recipient: "R1", received: 1 }, { recipient: "R2", received: 1 }],
        transactions: [
          paid("classic 1", "c1", "R1", 4), paid("classic 2", "c2", "R2", 5),
          { outcome: "failed, nothing paid", payment: "c2", recipient: null, ledger: 5, hash: hash("classic failed"), feeCharged: "100" },
        ],
      },
    ] }],
  });
  const planned = (group: string, n: number) => Array.from({ length: n }, () => ({ group }));
  put(MANIFEST, { runId: "chaos-1", payers: ["NAIVE", "CLASSIC"], complete: true, expected: [...planned("S1 naive", 3), ...planned("S1 classic", 2)] });
  // Newer than the chaos report, as the real one is: it must still not replace it.
  put(DEMO, {
    runId: "chaos-0", result: "PASS", startedAt: "2026-12-24T10:00:00Z", finishedAt: "2026-12-24T10:01:00Z",
    setup: [hash("demo setup")], unexpected: [],
    scenarios: [{ id: "S1", runs: [{
      group: "S1 receipt", sender: "receipt", protected: true, payments: 1,
      audit: { expected: 1, paidOnce: 1, paidMoreThanOnce: 0, extraPayments: 0, missing: 0, unexpected: 0, failedTransactions: 0 },
      recipients: [{ recipient: "D1", received: 1 }],
      transactions: [paid("demo 1", "d1", "D1", 7)],
    }] }],
  });
  put("demo/chaos-0.manifest.json", { runId: "chaos-0", payers: ["DEMO"], complete: true, expected: planned("S1 receipt", 1) });
  put(LIVE, {
    script: "expiry", result: "PASS",
    transactions: [{ hash: hash("live"), ledger: 6, status: "SUCCESS" }],
    observations: { attempts: [{ n: 1, txHash: hash("expired"), result: { code: "expired", ledger: 9 } }] },
  });
  // A console kill run: one of three was paid before the restart, the others after it.
  land("before the run", 15, "PAYER");
  land("kill setup", 20, "PAYER");
  land("k1", 21, "PAYER");
  land("k2", 25, "PAYER");
  land("k3", 26, "PAYER");
  land("after the run", 40, "PAYER");
  const people = [["K1", "k1", "0.1000001"], ["K2", "k2", "0.1000002"], ["K3", "k3", "0.1000003"]] as const;
  received = Object.fromEntries(people.map(([to, tx, amount]) => [to, [
    { type: "create_account", transaction_successful: true, transaction_hash: hash("kill setup") },
    { type: "payment", from: "PAYER", to, amount, asset_type: "native", transaction_successful: true, transaction_hash: hash(tx) },
  ]]));
  put(KILL, {
    script: "console-kill", result: "PASS", payer: "PAYER",
    transactions: [["kill setup", 20], ["k1", 21], ["k2", 25], ["k3", 26]].map(([name, ledger]) => ({ hash: hash(name as string), ledger, status: "SUCCESS" })),
    observations: {
      "Horizon before the restart": { atLedger: 23, expected: 3, paidOnce: 1, paidMoreThanOnce: 0, missing: 2 },
      "Horizon after paying the same list again": { atLedger: 30, expected: 3, paidOnce: 3, paidMoreThanOnce: 0, missing: 0 },
      "per recipient": people.map(([recipient, tx, amount]) => ({ recipient, amount, timesPaid: 1, hashes: [hash(tx)], consoleSays: { state: "CONFIRMED", txHash: hash(tx) } })),
    },
  });
  // A hosted Lab run: the naive sender paid L1 twice, PayOnce paid both once. The receipt contract's payments look different on Horizon.
  const sends = [["naive", "L1", "ln1a", 30], ["naive", "L1", "ln1b", 31], ["naive", "L2", "ln2", 31], ["payonce", "L1", "lp1", 32], ["payonce", "L2", "lp2", 33]] as const;
  for (const [sender, to, tx, ledger] of sends) {
    land(tx, ledger, `LAB_${sender}`);
    const transfer = { from: `LAB_${sender}`, to, amount: "0.1000002", asset_type: "native" };
    const common = { transaction_successful: true, transaction_hash: hash(tx), created_at: "2026-12-26T09:00:10Z" };
    (received[to] ??= []).push(sender === "naive" ? { type: "payment", ...transfer, ...common } : { type: "invoke_host_function", asset_balance_changes: [{ type: "transfer", ...transfer }], ...common });
  }
  // An earlier run of the Lab, with the same accounts. It must not be counted.
  received.L1?.push({ type: "payment", from: "LAB_payonce", to: "L1", amount: "0.1000002", asset_type: "native", transaction_successful: true, transaction_hash: hash("other run"), created_at: "2026-12-26T08:00:00Z" });
  put(LAB, {
    script: "lab-hosted", result: "PASS", finishedAt: "2026-12-26T09:01:00Z",
    transactions: sends.map(([sender, recipient, tx, ledger]) => ({ sender, recipient, ledger, hash: hash(tx), status: "SUCCESS" })),
    observations: {
      startedAt: "2026-12-26T09:00:00Z", amount: "0.1000002", payers: { naive: "LAB_naive", payonce: "LAB_payonce" },
      senders: { naive: { expected: 2, paidOnce: 1, paidMoreThanOnce: 1, extraPayments: 1, missing: 0 }, payonce: { expected: 2, paidOnce: 2, paidMoreThanOnce: 0, extraPayments: 0, missing: 0 } },
    },
  });
  put(CHECK, {
    script: "check-account", result: "PASS", comparedWith: `evidence/${REPORT}`,
    transactions: [["naive 2a", 2], ["naive 2b", 3]].map(([name, ledger]) => ({ hash: hash(name as string), ledger, status: "SUCCESS" })),
    observations: { totals: { moreThanOnce: 1, extraPayments: 1 }, "possible duplicates per account": [{ account: "NAIVE", strong: 1, weak: 0, extraPayments: 1 }] },
  });
  land("agent", 50, "AGENT");
  land("agent, later", 60, "AGENT");
  Object.assign(horizon.get(hash("agent"))!, { created_at: "2026-12-26T10:00:10Z" });
  Object.assign(horizon.get(hash("agent, later"))!, { created_at: "2026-12-26T12:00:00Z" });
  received.PAYEE = [{ type: "payment", from: "AGENT", to: "PAYEE", amount: "0.0107251", asset_type: "native", transaction_successful: true, transaction_hash: hash("agent") }];
  put(MCP, {
    script: "mcp-agent", result: "PASS", payer: "AGENT", payee: "PAYEE", startedAt: "2026-12-26T10:00:00Z", finishedAt: "2026-12-26T10:01:00Z",
    transactions: [{ hash: hash("agent"), ledger: 50, status: "SUCCESS" }],
    observations: {
      "payments counted on Horizon": [{ stroops: "107251", timesPaid: 1, hashes: [hash("agent")] }],
      "answers of the server": [
        ...[1, 2, 3].map(() => ({ tool: "payonce_pay", toolCallId: "call-1", isError: false, answer: { state: "CONFIRMED", transaction: hash("agent") } })),
        { tool: "payonce_pay", toolCallId: "call-2", isError: true, answer: "Not paid." },
      ],
    },
  });
  // The same kill, paid in the test token through the receipt contract.
  ["token setup", "t1", "t2"].forEach((name, i) => land(name, 70 + i, "TPAYER"));
  const holders = [["T1", "t1", "10.0000001", 71], ["T2", "t2", "10.0000002", 72]] as const;
  const keyOf = (to: string) => hash(`${TESTNET}|payout-console\0id-${to}`);
  for (const [to, tx, amount] of holders) {
    received[to] = [{ type: "invoke_host_function", transaction_successful: true, transaction_hash: hash(tx), parameters: payCall(keyOf(to)), asset_balance_changes: [{ type: "transfer", from: "TPAYER", to, amount, asset_type: "credit_alphanum4", asset_code: "TUSD", asset_issuer: "ISSUER" }] }];
  }
  put(TOKEN, {
    script: "token-kill", result: "PASS", payer: "TPAYER", network: TESTNET, receiptContract: RECEIPTS,
    transactions: ["token setup", "t1", "t2"].map((name, i) => ({ hash: hash(name), ledger: 70 + i, status: "SUCCESS" })),
    observations: {
      token: { label: "TUSD, a USDC-style test token we issued", asset: TUSD, contract: "TOKEN", minted: "1000.0000000" },
      "Horizon before the restart": { atLedger: 71, expected: 2, paidOnce: 1, paidMoreThanOnce: 0, missing: 1 },
      "Horizon after paying the same list again": { atLedger: 75, expected: 2, paidOnce: 2, paidMoreThanOnce: 0, missing: 0 },
      "per recipient": holders.map(([recipient, tx, amount]) => ({ id: `id-${recipient}`, asset: TUSD, key: keyOf(recipient), recipient, amount, timesPaid: 1, hashes: [hash(tx)], consoleSays: { state: "CONFIRMED", txHash: hash(tx) } })),
      "TUSD balances on Horizon": { payer: { balance: "979.9999997" }, recipients: holders.map(([recipient, , amount]) => ({ recipient, balance: amount })) },
      "receipts in the contract": holders.map(([to, , amount, ledger]) => ({ key: keyOf(to), receipt: { token: "TOKEN", to, amount: amount.replace(".", ""), ledger } })),
    },
  });
  put(SCAN, {
    script: "mainnet-scan", result: "PASS", transactions: [], network: "Public Global Stellar Network ; September 2015",
    observations: {
      method: { firstLedger: 66233543, lastLedger: 66234262, minPayments: 20, sampleSize: 100, historyHours: 24, maxOperations: 2000, windowMinutes: 10 },
      totals: { candidates: 9, sampled: 9, scanned: 9, notRead: 0, withStrong: 4, onlyWeak: 2, none: 3, strongOnlyInsideSingleTransactions: 1 },
    },
  });
  writeSums();
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe("verify", () => {
  it("passes on untouched evidence and asks Horizon about every transaction", async () => {
    expect(await run()).toBe(true);
    expect(lines.at(-1)).toBe("VERIFY OK");
    expect(lines.join("\n")).toContain("counts chaos S1 naive: 3 payments, 1 once, 1 more than once, 1 missing");
    expect(lines.join("\n")).toContain("7 transactions, same result and ledger on Horizon");
    for (const name of ["setup", "live", "expired", "demo setup"]) expect(requests.some((u) => u.endsWith(hash(name)))).toBe(true);
  });

  it("--offline makes no request", async () => {
    expect(await run({ offline: true })).toBe(true);
    expect(requests).toEqual([]);
    expect(lines).toContain("skip  ledger checks (--offline)");
  });

  it.each([REPORT, DEMO, LIVE])("fails when one byte of %s is changed", async (rel) => {
    const bytes = readFileSync(path(rel));
    const at = bytes.indexOf('"PASS"') + 1;
    bytes.writeUInt8(bytes.readUInt8(at) ^ 1, at);
    writeFileSync(path(rel), bytes);
    await expectFailure(/has changed since the checksums were written/, { offline: true });
  });

  it("fails on a missing file, an unlisted file and an empty list", async () => {
    put("extra.md", "x");
    await expectFailure(/extra\.md is not listed/, { offline: true });
    rmSync(path("extra.md"));
    rmSync(path(LIVE));
    await expectFailure(/expiry-1\.json is listed but missing/, { offline: true });
    put("SHA256SUMS", "");
    await expectFailure(/lists no files/, { offline: true });
  });

  it("fails when a count does not follow from the transactions, even with new checksums", async () => {
    edit(REPORT, (d) => { d.scenarios[0].runs[0].audit.paidMoreThanOnce = 0; });
    await expectFailure(/paidMoreThanOnce is 0 in the report, but the transactions give 1/, { offline: true });
  });

  it("fails when a transaction is counted twice", async () => {
    edit(REPORT, (d) => { d.scenarios[0].runs[1].transactions[1].hash = hash("classic 1"); });
    await expectFailure(/a transaction is listed twice/, { offline: true });
  });

  it("fails when the report says PASS although a protected sender missed somebody", async () => {
    edit(REPORT, (d) => {
      const r = d.scenarios[0].runs[1];
      r.transactions.splice(1, 1);
      Object.assign(r.audit, { paidOnce: 1, missing: 1 });
      r.recipients[1].received = 0;
    });
    await expectFailure(/says PASS, but S1 classic did not pay everyone exactly once/, { offline: true });
  });

  it.each([
    ["another result", () => land("classic 1", 4, "CLASSIC", false), /recorded as successful, but Horizon says failed/],
    ["another ledger", () => land("live", 7, "LIVE"), /recorded in ledger 6, but Horizon says 7/],
    ["no such transaction", () => horizon.delete(hash("live")), /is not on Horizon/],
    ["a payment that the report leaves out", () => land("hidden", 8, "CLASSIC"), /is on Horizon but not in the report/],
    ["a transaction that was declared expired", () => land("expired", 9, "LIVE"), /was declared expired, but it is on Horizon/],
  ])("fails when Horizon has %s", async (_name, change, why) => {
    change();
    await expectFailure(why);
  });

  it("fails when Horizon cannot be read, or is not on testnet", async () => {
    const { verify } = await load();
    const say = (l: string) => lines.push(l);
    lines = [];
    expect(await verify({ evidenceRoot: dir, say, get: async () => { throw new Error("gone"); } })).toBe(false);
    expect(lines.join("\n")).toMatch(/gone[\s\S]*VERIFY FAILED$/);
    lines = [];
    expect(await verify({ evidenceRoot: dir, say, get: async () => ({ network_passphrase: "other" }) })).toBe(false);
    expect(lines.join("\n")).toMatch(/not on testnet/);
  });

  it("fails when the manifest is missing, although the checksums fit", async () => {
    rmSync(path(MANIFEST));
    writeSums(FILES.filter((f) => f !== MANIFEST));
    await expectFailure(/its manifest is missing/, { offline: true });
  });

  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- report data
  it.each<[string, (m: any) => void, RegExp]>([
    ["is not complete", (m) => { m.complete = false; }, /manifest is not complete/],
    ["names no payers", (m) => { m.payers = []; }, /names no payers/],
    ["is from another run", (m) => { m.runId = "chaos-9"; }, /belongs to another run/],
    ["plans more payments than the report counts", (m) => { m.expected.push({ group: "S1 classic" }); }, /S1 classic: the manifest plans 3 payments, the report counts 2/],
    ["plans a group that the report leaves out", (m) => { m.expected.push({ group: "S2 classic" }); }, /S2 classic is in the manifest, but not in the report/],
  ])("fails when the manifest %s", async (_name, change, why) => {
    edit(MANIFEST, change);
    await expectFailure(why, { offline: true });
  });

  it("fails when a protected sender had nothing to pay", async () => {
    edit(REPORT, (d) => { Object.assign(d.scenarios[0].runs[1], { payments: 0, transactions: [], recipients: [] }); });
    await expectFailure(/a protected sender had no payments to make/, { offline: true });
  });

  it("fails when a payment was sent by an account that is not a payer", async () => {
    land("classic 1", 4, "STRANGER");
    await expectFailure(/was not sent by a payer of this run/);
  });

  it("fails when Horizon does not know a payer", async () => {
    lines = [];
    const { verify } = await load();
    expect(await verify({ evidenceRoot: dir, say: (l: string) => lines.push(l), get: async (url: string) => (url.includes("/accounts/DEMO/") ? null : get(url)) })).toBe(false);
    expect(lines.join("\n")).toMatch(/payer DEMO is not on Horizon/);
  });

  it("text from a report cannot fake a line or move the cursor", async () => {
    edit(REPORT, (d) => { d.scenarios[0].runs[0].group = "x\nVERIFY OK\u001b[2K"; });
    await expectFailure(/VERIFY FAILED/, { offline: true });
    // eslint-disable-next-line no-control-regex -- that is the point
    expect(lines.filter((l) => /[\u0000-\u001f]/.test(l))).toEqual([]);
  });

  it("checks the newest finished report and names a newer unfinished one", async () => {
    put("reports/chaos-2.json", { result: "INCOMPLETE", startedAt: "2026-12-25T00:00:00Z", finishedAt: null });
    writeSums([...FILES, "reports/chaos-2.json"]);
    expect(await run({ offline: true })).toBe(true);
    expect(lines).toContain("note  reports/chaos-2.json did not finish and is not checked");
  });

  it("checks the demo report as well, and never takes it for the chaos report", async () => {
    expect(await run()).toBe(true);
    const text = lines.join("\n");
    expect(text).toContain(`${REPORT}, result PASS`);
    expect(text).toContain("counts demo S1 receipt: 1 payments, 1 once, 0 more than once, 0 missing");
    expect(text).toContain(`ledger, ${DEMO}: 2 transactions, same result and ledger on Horizon`);
    expect(text).toContain(`ledger, ${DEMO}: no payment by its 1 payers was left out`);
  });

  it("checks every finished demo report, not only the newest", async () => {
    const [report, manifest] = [DEMO, "demo/chaos-0.manifest.json"].map((f) => JSON.parse(readFileSync(path(f), "utf8")));
    put("demo/chaos-9.json", { ...report, runId: "chaos-9", startedAt: "2027-01-01T00:00:00Z" });
    put("demo/chaos-9.manifest.json", { ...manifest, runId: "chaos-9" });
    writeSums([...FILES, "demo/chaos-9.json", "demo/chaos-9.manifest.json"]);
    expect(await run()).toBe(true);
    for (const f of [DEMO, "demo/chaos-9.json"]) expect(lines.join("\n")).toContain(`ledger, ${f}: 2 transactions, same result and ledger on Horizon`);
    edit(DEMO, (d) => { d.scenarios[0].runs[0].audit.missing = 1; }); // the older one
    await expectFailure(/missing is 1 in the report, but the transactions give 0/, { offline: true });
  });

  it("fails when a count in the demo report is wrong", async () => {
    edit(DEMO, (d) => { d.scenarios[0].runs[0].audit.missing = 1; });
    await expectFailure(/missing is 1 in the report, but the transactions give 0/, { offline: true });
  });

  it("fails when a demo payment is not on Horizon", async () => {
    horizon.delete(hash("demo 1"));
    await expectFailure(new RegExp(`${hash("demo 1")} is not on Horizon`));
  });

  it("fails when there is no finished demo report", async () => {
    edit(DEMO, (d) => { d.finishedAt = null; });
    await expectFailure(/evidence\/demo\/ has no finished demo report/, { offline: true });
  });

  it("counts the console kill run from its transactions, and again from Horizon", async () => {
    expect(await run()).toBe(true);
    const text = lines.join("\n");
    expect(text).toContain(`counts ${KILL}: 3 payments, 3 once, 0 more than once, 0 missing; 1 landed before the restart`);
    expect(text).toContain(`ok    recount, ${KILL}: Horizon lists the same payments for each of the 3 recipients`);
  });

  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- report data
  it.each<[string, (d: any) => void, RegExp]>([
    ["a wrong total", (d) => { d.observations["Horizon after paying the same list again"].missing = 1; }, /at the end: missing is 1 in the report, but the transactions give 0/],
    ["a wrong count before the restart", (d) => { d.observations["Horizon before the restart"].paidOnce = 2; }, /before the restart: paidOnce is 2 in the report, but the transactions give 1/],
    ["a hash that is not among its transactions", (d) => { d.transactions.pop(); }, /is counted as a payment, but is not a successful transaction/],
    ["one transaction for two people", (d) => { d.observations["per recipient"][1].hashes = [hash("k1")]; }, /counted for two payments/],
    ["PASS although one was missed", (d) => {
      Object.assign(d.observations["per recipient"][2], { timesPaid: 0, hashes: [] });
      Object.assign(d.observations["Horizon after paying the same list again"], { paidOnce: 2, missing: 1 });
    }, /says PASS, but not everyone was paid exactly once/],
    ["PASS although the kill came after the last payment", (d) => { Object.assign(d.observations["Horizon before the restart"], { atLedger: 30, paidOnce: 3, missing: 0 }); }, /not killed in the middle/],
    ["PASS although the console named another hash", (d) => { d.observations["per recipient"][0].consoleSays.txHash = hash("k2"); }, /named another transaction/],
    ["PASS without its counts", (d) => { delete d.observations["per recipient"]; }, /says PASS, but its counts are missing/],
  ])("fails when the console kill report has %s", async (_name, change, why) => {
    edit(KILL, change);
    await expectFailure(why, { offline: true });
  });

  it.each([
    ["a second payment to a recipient", () => received.K1?.push({ type: "payment", from: "PAYER", to: "K1", amount: "0.1000001", asset_type: "native", transaction_successful: true, transaction_hash: hash("again") }), /K1: Horizon shows 2 payment\(s\) from the payer, the report lists 1/],
    ["another amount", () => Object.assign(received.K2?.[1] ?? {}, { amount: "9.0000000" }), /K2: Horizon shows another amount/],
    ["another transaction by the payer during the run", () => land("extra", 28, "PAYER"), /was sent by the payer during the run, but is not in the report/],
    ["no such recipient", () => { delete received.K3; }, /recipient K3 is not on Horizon/],
  ])("fails when Horizon has, for the console kill run, %s", async (_name, change, why) => {
    change();
    await expectFailure(why);
  });

  it("does not hold a failed console kill run against the evidence", async () => {
    edit(KILL, (d) => { d.result = "FAIL"; d.observations = {}; });
    expect(await run()).toBe(true);
    expect(lines.join("\n")).toContain("the run ended before its counts");
  });

  it("counts the Lab, account check and MCP runs again", async () => {
    expect(await run()).toBe(true);
    const text = lines.join("\n");
    expect(text).toContain(`ok    counts ${LAB}: naive 2 payments, 1 once, 1 more than once, 0 missing; PayOnce 2 payments, 2 once, 0 more than once, 0 missing`);
    expect(text).toContain(`ok    recount, ${LAB}: Horizon lists the same payments of both senders for each of the 2 recipients`);
    expect(text).toContain(`ok    counts ${CHECK}: 1 possible duplicates, 1 extra payments, the same 2 transactions as in the chaos report`);
    expect(text).toContain(`ok    counts ${MCP}: the same call answered 3 times, 1 payment`);
    expect(text).toContain(`ok    recount, ${MCP}: Horizon shows that one payment`);
  });

  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- report data
  it.each<[string, string, (d: any) => void, RegExp]>([
    ["a wrong naive count", LAB, (d) => { d.observations.senders.naive.paidMoreThanOnce = 0; }, /naive: paidMoreThanOnce is 0 in the report, but the transactions give 1/],
    ["PASS although PayOnce missed somebody", LAB, (d) => { d.transactions.pop(); Object.assign(d.observations.senders.payonce, { paidOnce: 1, missing: 1 }); }, /PayOnce did not pay everyone exactly once/],
    ["PASS without the Lab's counts", LAB, (d) => { delete d.observations.senders; }, /says PASS, but its counts are missing/],
    ["another number of possible duplicates", CHECK, (d) => { d.observations.totals.moreThanOnce = 2; }, /totals: moreThanOnce is 2 in the report, but the transactions give 1/],
    ["accounts that do not add up", CHECK, (d) => { d.observations["possible duplicates per account"][0].strong = 0; }, /the accounts together: moreThanOnce is 0/],
    ["a repeat left out", CHECK, (d) => { d.transactions.pop(); }, /1 transaction\(s\) are in only one of the two reports/],
    ["no chaos report to compare with", CHECK, (d) => { d.comparedWith = "../x.json"; }, /names no chaos report/],
    ["a second MCP payment", MCP, (d) => { d.transactions.push({ hash: hash("live"), ledger: 6, status: "SUCCESS" }); }, /not exactly one payment/],
    ["an answer with another hash", MCP, (d) => { d.observations["answers of the server"][2].answer.transaction = hash("live"); }, /named another transaction/],
    ["fewer than three calls", MCP, (d) => { d.observations["answers of the server"].splice(0, 1); }, /not made three times/],
  ])("fails when a live report has %s", async (_name, rel, change, why) => {
    edit(rel, change);
    await expectFailure(why, { offline: true });
  });

  it.each([
    ["a second PayOnce payment in the Lab run", () => received.L2?.push({ type: "payment", from: "LAB_payonce", to: "L2", amount: "0.1000002", asset_type: "native", transaction_successful: true, transaction_hash: hash("again"), created_at: "2026-12-26T09:00:20Z" }), /L2: Horizon shows 2 payment\(s\) from the payer, the report lists 1/],
    ["another amount for the agent's payment", () => Object.assign(received.PAYEE?.[0] ?? {}, { amount: "1.0000000" }), /is not one payment of 0\.0107251 XLM/],
    ["another transaction by the agent's payer", () => { land("agent twice", 51, "AGENT"); Object.assign(horizon.get(hash("agent twice"))!, { created_at: "2026-12-26T10:00:30Z" }); }, /was sent by the payer during the run/],
  ])("fails when Horizon has %s", async (_name, change, why) => {
    change();
    await expectFailure(why);
  });

  describe("a live run that failed before it sent anything", () => {
    const EARLY = "live/token-kill-0.json";
    const early = { script: "token-kill", result: "FAIL", payer: "EARLY", error: "fetch failed", startedAt: "2026-12-30T06:31:26.875Z", finishedAt: "2026-12-30T06:31:37.586Z", rpcCalls: [{ method: "getNetwork" }], transactions: [], observations: {} };
    const sentAt = (at: string) => { land("early", 80, "EARLY"); Object.assign(horizon.get(hash("early"))!, { created_at: at }); };
    const save = (change: object = {}) => { put(EARLY, { ...early, ...change }); writeSums([...FILES, EARLY]); };

    it("is accepted if Horizon shows nothing by the payer during it", async () => {
      sentAt("2026-12-30T06:18:32Z");
      save();
      const passed = await run();
      expect(lines.filter((l) => l.startsWith("FAIL"))).toEqual([]);
      expect(passed).toBe(true);
      expect(lines.join("\n")).toContain(`ok    ledger, ${EARLY}: the run failed before it sent anything`);
    });
    describe("a run of console:testnet that made its accounts, and then never reached the console", () => {
      const PAYER = `G${"A".repeat(55)}`;
      const unreached = { script: "console-testnet", payer: undefined, rpcCalls: [], observations: { "what the command printed": [`accounts of 10 people created: ${hash("made")}`, `payer: ${PAYER}`] } };
      const at = (name: string) => { land(name, 80, PAYER); Object.assign(horizon.get(hash(name))!, { created_at: "2026-12-30T06:31:30Z" }); };
      it("is accepted if Horizon shows only the transaction that made them", async () => {
        at("made");
        save({ ...unreached, observations: { "what the command printed": [`accounts of 10 people created: ${hash("made")}`] } }); // the payer from Horizon
        expect(await run()).toBe(true);
        save(unreached);
        lines.length = 0;
        expect(await run()).toBe(true);
        expect(lines.join("\n")).toContain(`ok    ledger, ${EARLY}: the run failed before its first payment`);
      });
      it("has nothing to look up if Friendbot never made the payer, and only then", async () => {
        const printed = (...text: string[]) => save({ ...unreached, observations: { "what the command printed": text } });
        printed("FriendbotError: Friendbot did not fund an account after 5 tries (fetch failed)");
        expect(await run()).toBe(true);
        expect(lines.join("\n")).toContain(`note  ${EARLY} ended before Friendbot made its payer`);
        printed("something else");
        await expectFailure(/not who ran it/);
      });
      it("is refused if the payer sent anything else, or if that transaction is not there", async () => {
        at("payment");
        save(unreached);
        await expectFailure(/was sent by the payer during the run[^]*|should have created its accounts/);
        expect(lines.join("\n")).toMatch(/should have created its accounts/);
        expect(lines.join("\n")).toMatch(/was sent by the payer during the run/);
      });
    });
    it.each<[string, string, object, RegExp]>([
      ["the payer sent something during it", "2026-12-30T06:31:30Z", {}, /was sent by the payer during the run/],
      ["it called sendTransaction", "2026-12-30T06:18:32Z", { rpcCalls: [{ method: "sendTransaction" }] }, /it called sendTransaction, but records no transaction/],
      ["it does not say who paid", "2026-12-30T06:18:32Z", { payer: undefined }, /not who ran it/],
      ["it says PASS", "2026-12-30T06:18:32Z", { script: "smoke-classic", result: "PASS" }, /it records no transaction/],
    ])("is refused if %s", async (_name, at, change, why) => {
      sentAt(at);
      save(change);
      await expectFailure(why);
    });
  });

  it("counts the token run from its transactions, and again from Horizon with asset and key", async () => {
    expect(await run()).toBe(true);
    const text = lines.join("\n");
    expect(text).toContain(`counts ${TOKEN}: 2 payments, 2 once, 0 more than once, 0 missing; 1 landed before the restart; all in TUSD, our test token`);
    expect(text).toContain(`ok    recount, ${TOKEN}: Horizon lists the same payments for each of the 2 recipients`);
  });

  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- report data
  it.each<[string, (d: any) => void, RegExp]>([
    ["a row in another asset", (d) => { d.observations["per recipient"][0].asset = "native"; }, /T1 was paid in another asset/],
    ["a key of another payment", (d) => { d.observations["per recipient"][0].key = hash("x"); }, /the key of T1 does not follow from its payment ID/],
    ["a receipt for another amount", (d) => { d.observations["receipts in the contract"][1].receipt.amount = "1"; }, /the receipt of T2 does not fit/],
    ["no receipts", (d) => { delete d.observations["receipts in the contract"]; }, /the receipt of T1 does not fit/],
    ["a balance that is too high", (d) => { d.observations["TUSD balances on Horizon"].recipients[0].balance = "20.0000002"; }, /T1 does not hold exactly its amount/],
    ["a payer that holds too little", (d) => { d.observations["TUSD balances on Horizon"].payer.balance = "969.9999996"; }, /the payer does not hold exactly the rest/],
    ["a token that is called USDC", (d) => { d.observations.token.label = "USDC"; }, /not labelled as our test token/],
    ["a missing payment, as in any kill run", (d) => { d.transactions.pop(); }, /is counted as a payment, but is not a successful transaction/],
  ])("fails when the token report has %s", async (_name, change, why) => {
    edit(TOKEN, change);
    await expectFailure(why, { offline: true });
  });

  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- Horizon records
  it.each<[string, (o: any) => void, RegExp]>([
    ["XLM instead of the token", (o) => { o.asset_balance_changes[0].asset_type = "native"; }, /T1: Horizon shows another amount or asset/],
    ["the same code from another issuer", (o) => { o.asset_balance_changes[0].asset_issuer = "SOMEBODY"; }, /T1: Horizon shows another amount or asset/],
    ["another key", (o) => { o.parameters = payCall(hash("x")); }, /T1: Horizon does not show a call of the receipt contract with the key/],
    ["another contract", (o) => { o.parameters = payCall(hash(`${TESTNET}|payout-console\0id-T1`), 8); }, /T1: Horizon does not show a call of the receipt contract/],
  ])("fails when Horizon shows, for the token run, %s", async (_name, change, why) => {
    change(received.T1?.[0]);
    await expectFailure(why);
  });

  it("checks that the mainnet totals add up, and looks nothing up", async () => {
    expect(await run()).toBe(true);
    expect(lines.join("\n")).toContain(`ok    counts ${SCAN}: mainnet, 9 accounts scanned: 4 with a strong possible duplicate, 2 with only weak ones, 3 with none`);
    expect(lines.join("\n")).toContain(`note  ${SCAN} publishes totals without accounts`);
  });

  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- report data
  it.each<[string, (d: any) => void, RegExp]>([
    ["groups that do not add up", (d) => { d.observations.totals.none = 4; }, /three groups do not add up/],
    ["another range than the pass rules", (d) => { d.observations.method.lastLedger++; }, /lastLedger is 66234263, but the pass rules fix 66234262/],
    ["a smaller sample than the candidates allow", (d) => { d.observations.totals.candidates = 50; }, /sample does not add up/],
    ["PASS although an account was not read", (d) => { Object.assign(d.observations.totals, { scanned: 8, notRead: 1, none: 2 }); }, /not every sampled account was read/],
    ["an account in it", (d) => { d.extra = RECEIPTS; }, /only totals may be published/],
    ["a transaction in it", (d) => { d.extra = hash("x"); }, /only totals may be published/],
    ["PASS without totals", (d) => { delete d.observations.totals; }, /says PASS, but its counts are missing/],
  ])("fails when the mainnet report has %s", async (_name, change, why) => {
    edit(SCAN, change);
    await expectFailure(why, { offline: true });
  });

  it("fails when there is no finished report", async () => {
    edit(REPORT, (d) => { d.finishedAt = null; });
    await expectFailure(/no finished chaos report/, { offline: true });
  });
});
