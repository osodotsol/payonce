// One payout list and its progress. The list is saved to a file before anything is paid. The state of
// each payment is never saved here: it is always read from PayOnce, which is the only one that knows.

import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { isFinal, keyToHex } from "payonce";

/** States the console adds to PayOnce's own, for rows that PayOnce does not hold. */
export const NOT_STARTED = "NOT_STARTED";
export const CHECKING = "CHECKING";
export const REFUSED = "REFUSED";

export class Busy extends Error {}

/** @param {{ payonce: import("payonce").PayOnce, file: string, log?: (line: string) => void }} o */
export function createBatch({ payonce, file, log = () => undefined }) {
  /** @type {{ rows: any[], started: boolean, finished: boolean, known: string[], errors: Record<string, { refused: boolean, text: string }> } | null} */
  let batch = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : null;
  let running = null;
  /** Rows that were in the store before this list was started, until PayOnce has compared them. */
  let unchecked = new Set(batch?.finished ? [] : batch?.known);
  let trouble = null;

  function save() {
    // Written next to it and then renamed, so a crash leaves the old file or the new one.
    writeFileSync(`${file}.new`, JSON.stringify(batch, null, 2));
    renameSync(`${file}.new`, file);
  }

  function rowState(row) {
    const error = batch.errors[row.id];
    if (error?.refused) return { state: REFUSED, reason: error.text, evidence: null };
    if (!batch.started) return { state: NOT_STARTED, reason: null, evidence: null };
    if (unchecked.has(row.id)) return { state: CHECKING, reason: null, evidence: null };
    const status = payonce.status(row.id);
    if (!status) return { state: NOT_STARTED, reason: error?.text ?? null, evidence: null };
    return { state: status.state, reason: status.reason ?? (isFinal(status.state) ? null : error?.text ?? null), evidence: status.evidence };
  }

  const view = () => (batch ? batch.rows.map((row) => ({ ...row, ...rowState(row) })) : []);

  async function run() {
    const note = ({ key, error }) => {
      if (!error || !batch.rows.some((r) => r.id === key)) return;
      // A row PayOnce never accepted is refused. Any other error leaves the payment open, to be resumed.
      const refused = error.name === "KeyConflict" || payonce.status(key) === null;
      const text = error.name === "KeyConflict" ? "This id was already used for a payment to another address, or with another amount or asset. Nothing was sent. Use a new id for a new payment." : error.message;
      batch.errors[key] = { refused, text };
    };
    batch.errors = {};
    (await payonce.resume()).forEach(note); // finish what an earlier process left open
    const payments = batch.rows.map((r) => ({ key: r.id, to: r.address, asset: r.asset, amount: r.amount }));
    (await payonce.payBatch(payments)).forEach(note); // a row that is already paid is not sent again
    unchecked = new Set();
    batch.finished = view().every((r) => r.state === REFUSED || isFinal(r.state));
    save();
  }

  function start() {
    if (!batch) throw new Busy("there is no payout list yet");
    if (running) return;
    if (!batch.started) {
      batch.known = batch.rows.filter((r) => payonce.status(r.id) !== null).map((r) => r.id);
      unchecked = new Set(batch.known);
      batch.started = true;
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

  return {
    /** Replaces the list. Refused while payments are being made or are still open. */
    set(rows) {
      if (running || (batch?.started && !batch.finished)) throw new Busy("the current list is not finished yet");
      batch = { rows, started: false, finished: false, known: [], errors: {} };
      unchecked = new Set();
      trouble = null;
      save();
    },
    start,
    /** At startup: go on with a list that was started and not finished. */
    resume() {
      if (batch?.started && !batch.finished) {
        log("a payout list was not finished; going on with it");
        start();
      }
    },
    status: () => ({ started: Boolean(batch?.started), finished: Boolean(batch?.finished), running: running !== null, trouble, rows: view() }),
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
}
