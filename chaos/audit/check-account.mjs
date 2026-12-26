// Check an account: which of its payments look like one payment made more than once? Reads Horizon only and never
// signs. It uses the reading code of the ledger audit (audit.mjs), but it has no manifest: nobody says what was
// expected. So it can only point at possible duplicates. Whether one was a mistake is not on the ledger.

import { StrKey } from "@stellar/stellar-sdk";
import { getJson, paymentKey, transfersOf } from "./audit.mjs";

export const NETWORKS = {
  testnet: { horizonUrl: "https://horizon-testnet.stellar.org", passphrase: "Test SDF Network ; September 2015", explorer: "testnet" },
  mainnet: { horizonUrl: "https://horizon.stellar.org", passphrase: "Public Global Stellar Network ; September 2015", explorer: "public" },
};
export const DEFAULT_WINDOW_MINUTES = 10;
export const DEFAULT_MAX_OPERATIONS = 10_000;
export const NOTE =
  "The ledger does not show intent. Recurring payments, such as a salary or a subscription, look the same, and a deposit address may get the same memo every time. Each entry is a question to answer from your own records, not a verdict.";

/** Something the caller has to change. */
export class CheckAccountInput extends Error {}

/** A date or a time in UTC, as milliseconds. A date alone means its first moment, or its last one with `end`. */
export function parseTime(text, end = false) {
  const day = /^\d{4}-\d{2}-\d{2}$/.test(text);
  const time = /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2}(\.\d+)?)?Z)?$/.test(text) ? Date.parse(text) : NaN;
  // Date.parse turns 30 February into a day in March.
  if (Number.isNaN(time) || new Date(time).toISOString().slice(0, 10) !== text.slice(0, 10)) {
    throw new CheckAccountInput(`"${text}" is not a date such as 2026-12-24, or a time in UTC such as 2026-12-24T15:00:00Z`);
  }
  return day && end ? time + 86_400_000 - 1 : time;
}

const decimal = (units) => {
  const digits = units.toString().padStart(8, "0");
  return `${digits.slice(0, -7)}.${digits.slice(-7)}`.replace(/\.?0+$/, "");
};

/** The PayOnce key in a contract call, whichever receipt contract it went to. */
function receiptKey(o) {
  const called = Buffer.from(o.parameters?.[0]?.value ?? "", "base64");
  if (called.length !== 40 || called.readUInt32BE(0) !== 18 || called.readUInt32BE(4) !== 1) return null;
  return paymentKey(o, StrKey.encodeContract(called.subarray(8)));
}

/** The payments an account made in one operation. */
function paymentsIn(o, account) {
  const memo = o.transaction?.memo && o.transaction.memo_type !== "none" ? `${o.transaction.memo_type}:${o.transaction.memo}` : null;
  return transfersOf(o, account)
    .filter((t) => t.recipient !== account && t.units > 0n) // a swap with itself pays nobody
    .map((t) => {
      // An exchange may give many customers one account and tell them apart by a muxed address or ID.
      const change = o.asset_balance_changes?.find((c) => c.type === "transfer" && c.from === account && c.to === t.recipient);
      const muxed = o.type === "invoke_host_function" ? change?.destination_muxed_id : o.to_muxed;
      return { ...t, muxed: muxed ? String(muxed) : null, hash: o.transaction_hash, at: o.created_at, time: Date.parse(o.created_at), ledger: o.transaction?.ledger ?? null, memo, key: receiptKey(o) };
    });
}

const groupBy = (items, keyOf) => {
  const groups = new Map();
  for (const item of items) {
    const key = keyOf(item);
    if (key !== null) groups.set(key, [...(groups.get(key) ?? []), item]);
  }
  return [...groups.values()];
};
const hashesOf = (payments) => [...new Set(payments.map((p) => p.hash))];

/** Payments in runs, each one at most `windowMs` after the one before it. */
function runs(payments, windowMs) {
  const found = [];
  for (const p of payments) {
    const run = found.at(-1);
    if (run && p.time - run.at(-1).time <= windowMs) run.push(p);
    else found.push([p]);
  }
  return found;
}

/**
 * Pure: the same records always give the same answer.
 * @param {string} account
 * @param {object[]} operations Horizon's operation records, with their transactions joined.
 */
export function findPossibleDuplicates(account, operations, { windowMinutes = DEFAULT_WINDOW_MINUTES, explorer = "testnet" } = {}) {
  const payments = operations
    .filter((o) => o.transaction_successful)
    .flatMap((o) => paymentsIn(o, account))
    .sort((a, b) => a.time - b.time);
  const possibleDuplicates = groupBy(payments, (p) => [p.recipient, p.muxed, p.asset, p.units].join("|"))
    .filter((group) => group.length > 1)
    .map((group) => {
      const repeated = (groups, why, text) => {
        const several = groups.filter((g) => g.length > 1);
        return several.length ? [{ why, text, hashes: hashesOf(several.flat()) }] : [];
      };
      const strong = [
        ...repeated(groupBy(group, (p) => p.key), "receiptKey", "same PayOnce receipt key"),
        ...repeated(groupBy(group, (p) => p.memo), "memo", "same memo"),
        ...repeated(runs(group, windowMinutes * 60_000), "window", `repeated within ${windowMinutes} minutes`),
      ];
      const [first] = group;
      return {
        strength: strong.length ? "strong" : "weak",
        reasons: strong.length ? strong : [{ why: "details", text: `same recipient, asset and amount, more than ${windowMinutes} minutes apart`, hashes: hashesOf(group) }],
        recipient: first.recipient,
        ...(first.muxed && { recipientMuxed: first.muxed }),
        asset: first.asset,
        amount: decimal(first.units),
        count: group.length,
        payments: group.map(({ hash, at, ledger }) => ({ hash, at, ledger, link: `https://stellar.expert/explorer/${explorer}/tx/${hash}` })),
      };
    })
    .sort((a, b) => a.strength.localeCompare(b.strength) || b.count - a.count); // "strong" comes before "weak"
  const some = (strength) => possibleDuplicates.filter((d) => d.strength === strength).length;
  return {
    payments: payments.length,
    summary: { strong: some("strong"), weak: some("weak"), extraPayments: possibleDuplicates.reduce((n, d) => n + d.count - 1, 0) },
    possibleDuplicates,
  };
}

/** Operations of the account in a time range, newest first. Stops at `max`, and then says that it is not complete. */
async function readRange(horizonUrl, account, { from, to, max, get }) {
  const found = [];
  let read = 0;
  for (let cursor = ""; ; ) {
    const page = await get(`${horizonUrl}/accounts/${account}/operations?order=desc&limit=200&join=transactions${cursor && `&cursor=${cursor}`}`);
    const records = page?._embedded?.records;
    if (!records) throw new Error(`Horizon does not know the account ${account} on this network`);
    for (const o of records) {
      if (read >= max) return { operations: found, read, complete: false };
      const time = Date.parse(o.created_at);
      if (Number.isNaN(time)) throw new Error("Horizon gave an operation without a time");
      if (from !== null && time < from) return { operations: found, read, complete: true };
      read++;
      if (to === null || time <= to) found.push(o);
    }
    if (records.length < 200) return { operations: found, read, complete: true };
    const next = records.at(-1).paging_token;
    if (next === cursor) throw new Error("Horizon keeps giving the same page");
    cursor = next;
  }
}

/** Read an account's payments from Horizon and list the possible duplicates. */
export async function checkAccount(account, options = {}) {
  const { network = "testnet", from, to, windowMinutes = DEFAULT_WINDOW_MINUTES, maxOperations = DEFAULT_MAX_OPERATIONS, tries, pauseMs } = options;
  if (!StrKey.isValidEd25519PublicKey(account)) throw new CheckAccountInput("the account must be a Stellar account address (G...)");
  if (!Object.hasOwn(NETWORKS, network)) throw new CheckAccountInput('the network must be "testnet" or "mainnet"');
  if (!Number.isFinite(windowMinutes) || windowMinutes <= 0) throw new CheckAccountInput("the window must be a number of minutes above 0");
  if (!Number.isSafeInteger(maxOperations) || maxOperations <= 0) throw new CheckAccountInput("the most operations to read must be a whole number above 0");
  const range = { from: from === undefined ? null : parseTime(from), to: to === undefined ? null : parseTime(to, true) };
  if (range.from !== null && range.to !== null && range.from > range.to) throw new CheckAccountInput("the range ends before it starts");

  const { passphrase, explorer, ...own } = NETWORKS[network];
  const horizonUrl = options.horizonUrl ?? own.horizonUrl;
  const get = (url) => getJson(url, { ...(tries && { tries }), ...(pauseMs !== undefined && { pauseMs }) });
  // The server decides whose history this is, so ask it first.
  if ((await get(`${horizonUrl}/`))?.network_passphrase !== passphrase) throw new Error(`Horizon is not on ${network}`);
  const { operations, read, complete } = await readRange(horizonUrl, account, { ...range, max: maxOperations, get });
  const iso = (ms) => (ms === null ? null : new Date(ms).toISOString());
  return {
    account, network, source: horizonUrl, readAt: new Date().toISOString(),
    from: iso(range.from), to: iso(range.to), windowMinutes, operationsRead: read, complete,
    ...findPossibleDuplicates(account, operations, { windowMinutes, explorer }),
    note: NOTE,
  };
}

const count = (n, one, many) => `${n} ${n === 1 ? one : many}`;
export const assetLabel = (asset) => (asset === "native" ? "XLM" : asset);

/** The result as lines for a terminal. */
export function checkAccountLines(r) {
  const lines = [
    `account ${r.account} on ${r.network}, ${r.from ?? "from the start"} to ${r.to ?? "now"}`,
    `${count(r.payments, "payment", "payments")} sent, read from Horizon (${count(r.operationsRead, "operation", "operations")})`,
  ];
  if (!r.complete) lines.push(`NOT COMPLETE: only the newest ${r.operationsRead} operations were read. Use a shorter range (--from) or a higher --max-operations.`);
  const { strong, weak } = r.summary;
  lines.push(strong + weak ? `possible duplicates: ${strong} strong, ${weak} weak` : "no possible duplicates found");
  for (const d of r.possibleDuplicates) {
    lines.push("", `${d.strength.toUpperCase()}  ${d.count} x ${d.amount} ${assetLabel(d.asset)} to ${d.recipientMuxed ? `${d.recipient} (${d.recipientMuxed})` : d.recipient}`, `  reason: ${d.reasons.map((x) => x.text).join("; ")}`);
    for (const p of d.payments) lines.push(`  ${p.at}  ${p.hash}`);
  }
  lines.push("", NOTE);
  return lines;
}
