// The ledger audit. It answers one question from Horizon alone: how many times did each expected
// payment land? It never opens PayOnce's store and imports nothing from the library, so a mistake
// there cannot hide itself here.
//
// How a payment on the ledger is tied to a business key:
// - Receipt mode: exactly. The call to pay() of the manifest's receipt contract carries the 32-byte key,
//   sha256(namespace, business key), and Horizon shows it.
// - Classic mode and naive senders: the ledger holds no business key. The payment is tied by payer,
//   recipient, amount and asset, so a manifest must not use the same four for two keys. The chaos runs
//   give every key a recipient of its own.

import { createHash } from "node:crypto";
import { StrKey } from "@stellar/stellar-sdk";
import { plain } from "../secrets.mjs";

export const HORIZON_URL = "https://horizon-testnet.stellar.org";
const NETWORK = "testnet";
const MODES = ["classic", "receipt", "naive"];

/**
 * @typedef {object} Expected
 * @property {string} businessKey
 * @property {string} recipient
 * @property {string} amount Decimal string, e.g. "0.0100000".
 * @property {string} asset "native" or "CODE:ISSUER".
 * @property {"classic" | "receipt" | "naive"} mode
 * @property {string} [payer] Needed when the manifest has more than one payer.
 * @property {string} [group] A label to add results up by, e.g. "S1 naive".
 *
 * @typedef {object} Manifest
 * @property {string} runId
 * @property {"testnet"} network
 * @property {string[]} payers Every account the payments came from.
 * @property {string} [keyNamespace] What the library hashed the business keys with (receipt mode).
 * @property {string} [receiptContract] The contract that has to have made them (receipt mode).
 * @property {boolean} [complete] True when the payers made no payments outside this manifest, so that any
 *   other payment is reported as unexpected.
 * @property {Expected[]} expected
 */

// ---------- Horizon ----------

/** GET with patience: Horizon limits requests per hour, and a failed read says nothing about payments. */
export async function getJson(url, { tries = 8, pauseMs = 1500 } = {}) {
  for (let attempt = 1; ; attempt++) {
    let failure;
    let wait = pauseMs * attempt;
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(20_000) });
      if (res.ok) return await res.json();
      if (res.status === 404) return null;
      failure = new Error(`Horizon answered ${res.status}`);
      wait = Math.max(wait, Math.min(60, Number(res.headers.get("retry-after")) || 0) * 1000);
    } catch (e) {
      failure = e;
    }
    if (attempt >= tries) throw new Error(`could not read ${url}: ${failure.message}`);
    await new Promise((r) => setTimeout(r, wait));
  }
}

/** Every operation of an account, oldest first, failed ones too. */
export async function readOperations(horizonUrl, account, options) {
  const found = [];
  for (let cursor = "0"; ; cursor = found.at(-1).paging_token) {
    const page = await getJson(`${horizonUrl}/accounts/${account}/operations?order=asc&limit=200&include_failed=true&join=transactions&cursor=${cursor}`, options);
    if (!page) throw new Error(`Horizon does not know the payer ${account}`);
    found.push(...page._embedded.records);
    if (page._embedded.records.length < 200) return found;
    if (found.at(-1).paging_token === cursor) throw new Error("Horizon keeps giving the same page");
  }
}

// ---------- Reading an operation ----------

const assetName = (o) => (o.asset_type === "native" ? "native" : `${o.asset_code}:${o.asset_issuer}`);

/** "0.01" to 100000n. Horizon always gives 7 decimals. */
export function units(decimal) {
  const match = /^(\d+)(?:\.(\d{1,7}))?$/.exec(decimal);
  if (!match) throw new Error(`"${decimal}" is not an amount`);
  return BigInt(match[1] + (match[2] ?? "").padEnd(7, "0"));
}

const PAY = "AAAADwAAAANwYXkA"; // the symbol "pay" as an XDR ScVal

/** The payment key in hex if the operation calls pay() of this contract, or null. It is the last argument. */
export function paymentKey(o, contract) {
  if (o.type !== "invoke_host_function" || !contract) return null;
  // An XDR ScVal of type address: type 18, then 1 for a contract, then its ID.
  const called = Buffer.from(o.parameters?.[0]?.value ?? "", "base64");
  if (called.length !== 40 || called.readUInt32BE(0) !== 18 || called.readUInt32BE(4) !== 1) return null;
  if (!called.subarray(8).equals(Buffer.from(StrKey.decodeContract(contract))) || o.parameters[1]?.value !== PAY) return null;
  // An XDR ScVal of type bytes: type 13, length 32, then the key.
  const last = Buffer.from(o.parameters?.at(-1)?.value ?? "", "base64");
  return last.length === 40 && last.readUInt32BE(0) === 13 ? last.subarray(8).toString("hex") : null;
}

/** Every payment out of `payer` in an operation: classic payments and contract transfers. */
export function transfersOf(o, payer) {
  if (o.type === "invoke_host_function") {
    return (o.asset_balance_changes ?? [])
      .filter((c) => c.type === "transfer" && c.from === payer)
      .map((c) => ({ recipient: c.to, units: units(c.amount), asset: assetName(c) }));
  }
  const isPayment = o.type === "payment" || o.type.startsWith("path_payment");
  if (!isPayment || (o.from ?? o.source_account) !== payer) return [];
  return [{ recipient: o.to, units: units(o.amount), asset: assetName(o) }];
}

// ---------- The manifest ----------

const ACCOUNT = /^G[A-Z2-7]{55}$/;
const keyOf = (namespace, businessKey) => createHash("sha256").update(`${namespace}\0${businessKey}`, "utf8").digest("hex");
const identity = (payer, recipient, amount, asset) => [payer, recipient, amount, asset].join("|");

/** Throws if the manifest could not give a sure answer. */
export function checkManifest(m) {
  const fail = (why) => {
    throw new Error(`manifest: ${why}`);
  };
  if (typeof m !== "object" || m === null) fail("not a JSON object");
  if (m.network !== NETWORK) fail(`network must be "${NETWORK}"`);
  if (typeof m.runId !== "string") fail("runId is missing");
  if (!Array.isArray(m.payers) || m.payers.length === 0) fail("payers is empty");
  if (m.payers.some((p) => !ACCOUNT.test(p))) fail("every payer must be an account address (G...)");
  if (!Array.isArray(m.expected) || m.expected.length === 0) fail("expected is empty");
  const seen = new Map();
  for (const e of m.expected) {
    const where = `"${e?.businessKey}"`;
    for (const field of ["businessKey", "recipient", "amount", "asset"]) {
      if (typeof e?.[field] !== "string" || !e[field]) fail(`${where} has no ${field}`);
    }
    if (!MODES.includes(e.mode)) fail(`${where} has an unknown mode`);
    const payer = e.payer ?? (m.payers.length === 1 ? m.payers[0] : fail(`${where} does not say which payer`));
    if (!m.payers.includes(payer)) fail(`the payer of ${where} is not in payers`);
    if (e.mode === "receipt" && !m.keyNamespace) fail("keyNamespace is needed to find receipt-mode keys");
    if (e.mode === "receipt" && !StrKey.isValidContract(m.receiptContract)) fail("receiptContract is needed to find receipt-mode payments");
    const id = e.mode === "receipt" ? `${payer}|${keyOf(m.keyNamespace, e.businessKey)}` : identity(payer, e.recipient, units(e.amount), e.asset);
    if (seen.has(id)) fail(`${where} and "${seen.get(id)}" cannot be told apart on the ledger: give each key its own recipient`);
    seen.set(id, e.businessKey);
  }
  return m;
}

// ---------- The audit ----------

const link = (hash) => `https://stellar.expert/explorer/testnet/tx/${hash}`;

/**
 * Count payments. Pure: the same records always give the same answer.
 * @param {Manifest} manifest
 * @param {Map<string, object[]>} operations Horizon's operation records per payer.
 */
export function auditOperations(manifest, operations) {
  checkManifest(manifest);
  const { payers, expected, keyNamespace, receiptContract, complete = false } = manifest;
  const rows = expected.map((e) => ({
    businessKey: e.businessKey,
    group: e.group ?? "all",
    mode: e.mode,
    payer: e.payer ?? payers[0],
    recipient: e.recipient,
    amount: e.amount,
    asset: e.asset,
    onChainKey: e.mode === "receipt" ? keyOf(keyNamespace, e.businessKey) : null,
    tiedBy: e.mode === "receipt" ? "payment key" : "payer, recipient, amount and asset",
    timesPaid: 0,
    payments: [],
  }));
  const byKey = new Map(rows.filter((r) => r.onChainKey).map((r) => [`${r.payer}|${r.onChainKey}`, r]));
  const byDetails = new Map(rows.filter((r) => !r.onChainKey).map((r) => [identity(r.payer, r.recipient, units(r.amount), r.asset), r]));
  const recipients = new Set(rows.map((r) => r.recipient));

  const unexpected = [];
  const outside = [];
  const failed = [];
  for (const payer of payers) {
    const records = operations.get(payer);
    if (!records) throw new Error(`no records were read for the payer ${payer}`);
    for (const o of records) {
      const hash = o.transaction_hash;
      if (!/^[0-9a-f]{64}$/.test(hash)) throw new Error("Horizon gave an operation without a transaction hash");
      const at = { hash, ledger: o.transaction?.ledger ?? null, feeCharged: o.transaction?.fee_charged ?? null, link: link(hash) };
      const key = paymentKey(o, receiptContract);
      if (!o.transaction_successful) {
        const row = (key && byKey.get(`${payer}|${key}`)) || (o.to && o.amount && byDetails.get(identity(payer, o.to, units(o.amount), assetName(o))));
        if (row || complete) failed.push({ ...at, payer, businessKey: row?.businessKey ?? null, group: row?.group ?? null, feeCharged: o.transaction?.fee_charged ?? null });
        continue;
      }
      for (const t of transfersOf(o, payer)) {
        const row = key ? byKey.get(`${payer}|${key}`) : byDetails.get(identity(payer, t.recipient, t.units, t.asset));
        if (row && row.recipient === t.recipient && units(row.amount) === t.units && row.asset === t.asset) {
          row.timesPaid++;
          row.payments.push(at);
          continue;
        }
        const payment = { ...at, payer, recipient: t.recipient, stroops: t.units.toString(), asset: t.asset };
        if (row) unexpected.push({ ...payment, why: `the key of "${row.businessKey}" was paid with other details`, group: row.group });
        else if (recipients.has(t.recipient)) unexpected.push({ ...payment, why: "a known recipient got a payment that matches no expected one", group: null });
        else if (complete) unexpected.push({ ...payment, why: "paid to somebody who is not in the manifest", group: null });
        else outside.push(payment);
      }
    }
  }

  const received = new Map();
  for (const r of rows) {
    const id = `${r.group}|${r.recipient}`;
    const seen = received.get(id) ?? { group: r.group, recipient: r.recipient, expected: 0, received: 0 };
    received.set(id, { ...seen, expected: seen.expected + 1, received: seen.received + r.timesPaid });
  }
  // Not by assignment: a group may have any name, even "__proto__".
  const groups = Object.fromEntries([...new Set(rows.map((r) => r.group))].map((name) => [name, summarise(rows.filter((r) => r.group === name), unexpected.filter((u) => u.group === name), failed.filter((f) => f.group === name))]));
  return {
    runId: manifest.runId,
    summary: summarise(rows, unexpected, failed),
    groups,
    rows,
    recipients: [...received.values()],
    unexpected,
    failed,
    /** Payments by these payers to people outside the manifest. Only listed, unless it is complete. */
    outside,
  };
}

function summarise(rows, unexpected, failed) {
  const duplicated = rows.filter((r) => r.timesPaid > 1);
  return {
    expected: rows.length,
    paidOnce: rows.filter((r) => r.timesPaid === 1).length,
    paidMoreThanOnce: duplicated.length,
    extraPayments: duplicated.reduce((n, r) => n + r.timesPaid - 1, 0),
    missing: rows.filter((r) => r.timesPaid === 0).length,
    unexpected: unexpected.length,
    failedTransactions: failed.length,
  };
}

/** Every expected payment landed once, and nothing else did. */
export const isClean = ({ expected, paidOnce, unexpected }) => paidOnce === expected && unexpected === 0;

/** Read Horizon and count. */
export async function audit(manifest, { horizonUrl = HORIZON_URL, ...options } = {}) {
  checkManifest(manifest);
  const root = await getJson(horizonUrl, options);
  if (root?.network_passphrase !== "Test SDF Network ; September 2015") throw new Error("Horizon is not on testnet");
  const operations = new Map();
  for (const payer of manifest.payers) operations.set(payer, await readOperations(horizonUrl, payer, options));
  return { readAt: new Date().toISOString(), source: horizonUrl, ...auditOperations(manifest, operations) };
}

/** The result as lines for a terminal. */
export function auditLines(result) {
  const cell = (v, n) => String(v).padStart(n);
  const lines = [`${"payments".padEnd(26)}${["expected", "once", "twice+", "missing", "unexpected"].map((h) => cell(h, 11)).join("")}`];
  const row = (name, s) => `${name.padEnd(26)}${[s.expected, s.paidOnce, s.paidMoreThanOnce, s.missing, s.unexpected].map((v) => cell(v, 11)).join("")}`;
  const groups = Object.entries(result.groups);
  if (groups.length > 1) lines.push(...groups.map(([name, s]) => row(name, s)));
  lines.push(row("total", result.summary));
  for (const r of result.rows.filter((x) => x.timesPaid !== 1)) {
    lines.push(`${r.timesPaid === 0 ? "MISSING" : `PAID ${r.timesPaid} TIMES`}  ${r.businessKey}  to ${r.recipient}`, ...r.payments.map((p) => `    ${p.link}`));
  }
  for (const u of result.unexpected) lines.push(`UNEXPECTED  ${u.stroops} stroops to ${u.recipient}: ${u.why}`, `    ${u.link}`);
  if (result.rows.some((r) => !r.onChainKey)) {
    lines.push("Note: classic payments carry no business key on the ledger. They are tied by payer, recipient, amount and asset.");
  }
  return lines.map(plain);
}
