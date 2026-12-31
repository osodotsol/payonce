// One payout list and its progress. The list is saved to a file before anything is paid. The state of
// each payment is never saved here: it is always read from PayOnce, which is the only one that knows.

import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { isFinal, keyToHex, toUnits } from "payonce";

/** States the console adds to PayOnce's own, for rows that PayOnce does not hold. */
export const NOT_STARTED = "NOT_STARTED";
export const CHECKING = "CHECKING";
export const REFUSED = "REFUSED";

export class Busy extends Error {}

const payments = (n) => `${n} unfinished payment${n === 1 ? "" : "s"}`;
const decimal = (units) => {
  const digits = units.toString().padStart(8, "0");
  return `${digits.slice(0, -7)}.${digits.slice(-7)}`.replace(/\.?0+$/, "");
};
const code = (asset) => (asset === "native" ? "XLM" : asset.split(":")[0]);

/**
 * `count` asks the public history which rows were paid twice; without it nobody is asked.
 * @param {{ payonce: import("payonce").PayOnce, file: string, activity: ReturnType<typeof import("./activity.mjs").createActivity>, count?: (o: object) => Promise<string[]>, log?: (line: string) => void }} o
 */
export function createBatch({ payonce, file, activity, count, log = () => undefined }) {
  /** @type {{ rows: any[], started: boolean, startedAt?: number, finished: boolean, known: string[], errors: Record<string, { refused: boolean, text: string }> } | null} */
  let batch = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : null;
  let running = null;
  /** Rows that were in the store before this list was started, until PayOnce has compared them. */
  let unchecked = new Set(batch?.finished ? [] : batch?.known);
  let trouble = null;
  /** How many rows an earlier process left open. Forgotten when somebody presses the button again. */
  let leftOpen = 0;
  /** What the last press of the button did. */
  let last = null;
  let sentNow = new Set();
  /** The answer of the public history: { state: "reading" | "done" | "failed", at, twice }. */
  let checked = null;

  function save() {
    // Written next to it and then renamed, so a crash leaves the old file or the new one.
    writeFileSync(`${file}.new`, JSON.stringify(batch, null, 2));
    renameSync(`${file}.new`, file);
  }

  /** The stored payment of this row, if it is the same payment and not only the same id. */
  function stored(row) {
    const status = payonce.status(row.id);
    return status && status.to === row.address && status.asset === row.asset && toUnits(status.amount) === toUnits(row.amount) ? status : null;
  }

  function rowState(row) {
    const error = batch.errors[row.id];
    if (error?.refused) return { state: REFUSED, reason: error.text, evidence: null };
    const status = batch.started ? payonce.status(row.id) : stored(row);
    if (batch.started && unchecked.has(row.id)) return { state: CHECKING, reason: null, evidence: null };
    if (!status) return { state: NOT_STARTED, reason: error?.text ?? null, evidence: null };
    return { state: status.state, reason: status.reason ?? (isFinal(status.state) ? null : error?.text ?? null), evidence: status.evidence };
  }

  const view = () => (batch ? batch.rows.map((row) => ({ ...row, ...rowState(row), retriesBlocked: activity.blocked(row.id) })) : []);
  const paid = (rows) => rows.filter((r) => r.state === "CONFIRMED");
  /** Amounts added up, one text for each asset on the list: "45.5 XLM". */
  const sums = (rows) => [...new Set(batch.rows.map((r) => r.asset))].map((asset) => `${decimal(rows.filter((r) => r.asset === asset).reduce((n, r) => n + BigInt(toUnits(r.amount)), 0n))} ${code(asset)}`).join(" and ");

  async function run() {
    const before = new Set(paid(view()).map((r) => r.id));
    const stopped = new Set(view().filter((r) => r.state === "NEEDS_ATTENTION").map((r) => r.id));
    sentNow = new Set();
    const note = ({ key, error }) => {
      if (!error || !batch.rows.some((r) => r.id === key)) return;
      // A row PayOnce never accepted is refused. Any other error leaves the payment open, to be resumed.
      const refused = error.name === "KeyConflict" || payonce.status(key) === null;
      const text = error.name === "KeyConflict" ? "This id was already used for a payment to another address, or with another amount or asset. Nothing was sent. Use a new id for a new payment." : error.message;
      batch.errors[key] = { refused, text };
    };
    /** Tells what became of a row, as soon as that is known. */
    const tell = ({ key, result, error }) => {
      if (error) return activity.add(key, error.name === "KeyConflict" || payonce.status(key) === null ? "Refused, nothing sent." : "Not finished yet.", { tone: "bad" });
      if (result.state === "NEEDS_ATTENTION" && !stopped.has(key)) return activity.add(key, "Stopped. This one needs you.", { tone: "bad" });
      if (result.state !== "CONFIRMED") return;
      if (before.has(key)) activity.repeated(key);
      else if (!result.evidence?.txHash) activity.add(key, "Already paid from somewhere else: its receipt is on the ledger.", { tone: "good" });
    };
    batch.errors = {};
    (await payonce.resume()).forEach(note); // finish what an earlier process left open
    const list = batch.rows.map((r) => ({ key: r.id, to: r.address, asset: r.asset, amount: r.amount }));
    (await payonce.payBatch(list, { onItem: tell })).forEach(note); // a row that is already paid is not sent again
    unchecked = new Set();
    const rows = view();
    batch.finished = rows.every((r) => r.state === REFUSED || isFinal(r.state));
    const fresh = paid(rows).filter((r) => !before.has(r.id) && r.evidence?.txHash);
    last = { alreadyPaid: before.size, sent: sentNow.size, moved: sums(fresh) };
    save();
    void check(fresh.length);
  }

  /** Never holds up a payment: it starts when the list is done, and its answer is only shown. */
  async function check(atLeast) {
    if (!count) return;
    const mine = (checked = { state: "reading", at: null, twice: [] });
    try {
      const rows = view().map((r) => ({ ...r, txHash: r.evidence?.txHash ?? null })).filter((r) => r.state === "CONFIRMED");
      const twice = await count({ rows, since: batch.startedAt, atLeast, known: activity.landed() });
      Object.assign(mine, { state: "done", at: new Date().toISOString(), twice });
    } catch (e) {
      mine.state = "failed";
      log(`could not count on the ledger: ${e.message}`);
    }
  }

  function start() {
    if (!batch) throw new Busy("there is no payout list yet");
    if (running) return;
    if (!batch.started) {
      batch.known = batch.rows.filter((r) => payonce.status(r.id) !== null).map((r) => r.id);
      // A row that is the same payment as the stored one needs no second look.
      unchecked = new Set(batch.rows.filter((r) => batch.known.includes(r.id) && !stored(r)).map((r) => r.id));
      batch.started = true;
      batch.startedAt = Date.now();
      save(); // before the first payment, so that a restart knows it has to go on
    }
    trouble = null;
    running = run()
      .catch((e) => {
        trouble = e.message;
        log(`the batch stopped: ${e.message}`);
      })
      .finally(() => {
        running = null;
      });
  }

  function summary(rows) {
    const twice = new Set([...(checked?.twice ?? []), ...rows.filter((r) => activity.landedFor(r.id) > 1).map((r) => r.id)]);
    const done = paid(rows);
    return {
      total: rows.length, paidOnce: done.filter((r) => !twice.has(r.id)).length, paidTwice: rows.filter((r) => twice.has(r.id)).length, missing: rows.length - done.length,
      moved: batch ? sums(done) : "0 XLM", listTotal: batch ? sums(batch.rows) : "0 XLM", counted: checked && { state: checked.state, at: checked.at },
    };
  }

  function banner(rows) {
    if (!batch) return null;
    if (leftOpen && !batch.finished) return `Found ${payments(leftOpen)} from before. ${running ? "Going on" : "Go on"} finishes them; nobody is paid twice.`;
    if (leftOpen) return `The ${payments(leftOpen)} from before ${leftOpen === 1 ? "is" : "are"} finished.`;
    if (running) return null;
    if (batch.started) return last?.alreadyPaid ? `${last.alreadyPaid} already paid. ${last.sent} sent. ${last.moved} moved.` : null;
    const already = paid(rows).length;
    if (already === rows.length) return `${already} already paid. 0 sent. ${sums([])} moved.`;
    return already ? `${already} of ${rows.length} are already paid. Pay all sends only the others.` : null;
  }

  return {
    /** Replaces the list. Refused while payments are being made or are still open. */
    set(rows) {
      if (running || (batch?.started && !batch.finished)) throw new Busy("the current list is not finished yet");
      batch = { rows, started: false, finished: false, known: [], errors: {} };
      unchecked = new Set();
      trouble = last = checked = null;
      leftOpen = 0;
      save();
    },
    /** The button. */
    press() {
      if (batch?.finished) leftOpen = 0;
      start();
    },
    /** At startup: go on with a list that was started and not finished. */
    resume() {
      if (batch?.started && !batch.finished) {
        leftOpen = batch.rows.filter((r) => !isFinal(rowState(r).state)).length;
        log("a payout list was not finished; going on with it");
        start();
      }
    },
    /** From the connection to the network: a payment is being sent, got no reply, or was looked up. */
    watch: {
      sending(hash) {
        const id = idOf(hash);
        if (id === null) return;
        sentNow.add(id);
        activity.sending(id, hash);
      },
      noReply: (hash) => activity.noReply(hash),
      seen(hash, answer) {
        const id = answer.status === "NOT_FOUND" ? null : idOf(hash);
        if (id !== null) activity.seen(id, hash, answer);
      },
    },
    status() {
      const rows = view();
      const names = new Map(rows.map((r) => [r.id, r.name || r.id]));
      return {
        started: Boolean(batch?.started), finished: Boolean(batch?.finished), running: running !== null, trouble, rows,
        summary: summary(rows), banner: banner(rows), activity: activity.list().map((e) => ({ ...e, who: names.get(e.id) ?? e.id })),
      };
    },
    /** Every payment with its hash and receipt, for the operator to keep. */
    proof: () =>
      view().map(({ id, name, address, amount, asset, state, reason, evidence }) => ({
        id, name, address, amount, asset, state, reason,
        txHash: evidence?.txHash ?? null,
        ledger: evidence?.ledger ?? null,
        resultCode: evidence?.resultCode ?? null,
        receiptKey: evidence?.receipt ? keyToHex(evidence.intentKey) : null,
        receipt: evidence?.receipt ?? null,
      })),
  };

  /** The payment on this list that a transaction belongs to. PayOnce saves it before the first send. */
  function idOf(hash) {
    return batch?.rows.find((r) => payonce.status(r.id)?.txHash === hash)?.id ?? null;
  }
}
