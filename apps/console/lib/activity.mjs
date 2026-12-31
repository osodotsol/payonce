// What happened, in plain words, and how often a payment was asked for again. For showing only: PayOnce decides what is
// paid, and never reads this. So a problem with its file stops no payment.

import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";

const MOST = 200;

/** @param {{ file: string, dryRun?: boolean, now?: () => Date }} o */
export function createActivity({ file, dryRun = false, now = () => new Date() }) {
  const ledger = dryRun ? "The pretend ledger" : "Stellar";
  let events = [];
  /** By payment id: its newest transaction, those that landed, and how many repeats sent nothing. */
  let payments = new Map();
  let next = 1;
  try {
    if (existsSync(file)) {
      const saved = JSON.parse(readFileSync(file, "utf8"));
      events = saved.events;
      payments = new Map(saved.payments);
      next = (events.at(-1)?.n ?? 0) + 1;
    }
  } catch {
    // It starts empty. The payments themselves are in PayOnce's store.
  }
  const noReply = new Set();
  let planned = false;

  function save() {
    if (planned) return;
    planned = true;
    setImmediate(() => {
      planned = false;
      try {
        writeFileSync(`${file}.new`, JSON.stringify({ events, payments: [...payments] }));
        renameSync(`${file}.new`, file);
      } catch {
        // Tried again with the next event.
      }
    });
  }

  const of = (id) => payments.get(id) ?? payments.set(id, { hash: null, landed: [], blocked: 0 }).get(id);

  function add(id, text, { tone = "", hash = null } = {}) {
    const last = events.findLast((e) => e.id === id);
    // The same thing again is one line with a count, not a new one.
    const again = last && last.text === text && last.hash === hash;
    if (again) events.splice(events.indexOf(last), 1);
    events.push({ n: next++, at: now().toISOString(), id, text, tone, hash, times: again ? last.times + 1 : 1 });
    events = events.slice(-MOST);
    save();
  }

  return {
    add,
    /** Newest first. */
    list: () => events.toReversed(),
    blocked: (id) => payments.get(id)?.blocked ?? 0,
    /** Every transaction of ours that landed, for any payment. */
    landed: () => new Set([...payments.values()].flatMap((p) => p.landed)),
    landedFor: (id) => payments.get(id)?.landed.length ?? 0,

    /** Called just before a signed payment is sent, the first time and every other time. */
    sending(id, hash) {
      const p = of(id);
      if (p.hash === hash) add(id, `${noReply.has(hash) ? "No reply" : `${ledger} does not show it yet`}. Sending the same signed payment again.`, { tone: "busy", hash });
      else add(id, p.hash ? "The earlier transaction can no longer pay. Sent a new one." : "Sent.", { tone: "busy", hash });
      p.hash = hash;
      noReply.delete(hash);
    },
    noReply: (hash) => void noReply.add(hash),
    /** The ledger's own answer about a transaction. */
    seen(id, hash, { status, ledger: at }) {
      const p = of(id);
      if (status === "SUCCESS" && !p.landed.includes(hash)) {
        p.landed.push(hash);
        add(id, `${ledger} confirmed it, in ledger ${at}.`, { tone: "good", hash });
      }
      if (status === "FAILED") add(id, `${ledger} refused this transaction. It moved no money.`, { tone: "bad", hash });
    },
    /** A payment that was paid before, asked for once more. */
    repeated(id) {
      of(id).blocked++;
      add(id, "Already paid, nothing sent.", { tone: "good" });
    },
  };
}
