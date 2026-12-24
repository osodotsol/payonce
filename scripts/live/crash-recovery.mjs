// Live crash test: a process paying through a SQLite file is killed at five points, in both modes. A
// new process on the same file must finish each payment, and the ledger must show it once.
// Command: node scripts/live/crash-recovery.mjs
// Proves: A process killed at five points (F07, F08, F09), in both modes: a new process finishes the payment, and it is made once.

import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { CRASH_POINTS } from "../../chaos/points.mjs";
import { startWorker } from "../../chaos/run-worker.mjs";
import { auditPayments, ledgerBefore, ledgerKey, main, xlm } from "./lib.mjs";

/** What the next process may find on disk. A lost reply can put a send one round later, as SENT. */
const FOUND = {
  "before-intent-saved": [null],
  "after-intent-saved": ["INTENT_SAVED"],
  "after-attempt-saved": ["SIGNED"],
  "after-send": ["SIGNED", "SENT"],
  "after-landing": ["SENT"],
};

export async function scenario(ctx) {
  const { report } = ctx;
  const engine = { pollMs: 1000, lockTtlMs: 10_000, ...ctx.engineOptions };
  const before = await ledgerBefore(ctx);
  const payments = [];
  const cases = [];
  let healthy = true;

  for (const mode of ctx.modes ?? ["classic", "receipt"]) {
    for (const [point, failureState] of Object.entries(CRASH_POINTS)) {
      const label = `${mode} ${failureState} ${point}`;
      const units = 1_000_001n + BigInt(payments.length); // 0.1 XLM and a bit: a different amount each
      const id = randomUUID();
      const config = {
        library: ctx.library, rpcUrl: ctx.rpcUrl, timeoutMs: ctx.timeoutMs ?? 15_000, mode, receiptContract: ctx.receiptContract,
        dbFile: join(ctx.workDir, `${id}.sqlite`), engine,
        payment: { key: `crash:${label}:${ctx.runId}`, to: ctx.payee, asset: "native", amount: xlm(units) },
      };
      const run = async (name, extra) => {
        const worker = await startWorker({ ...config, events: join(ctx.workDir, `${id}-${name}.jsonl`), ...extra }, { env: ctx.workerEnv }).done;
        ctx.calls.push(...worker.calls.map((c) => ({ ...c, worker: `${label}, ${name}` })));
        return worker;
      };

      const first = await run("first process", { action: "pay", crashAt: point });
      report.check(`${label}: the process was killed there`, first.diedAt === point, { code: first.code, signal: first.signal, error: first.error, last: first.dying });

      const second = await run("second process", { action: "recover" });
      const { found, resumed, result } = second;
      const saved = found?.attempts.at(-1);
      const asLeft =
        FOUND[point].includes(found?.state) &&
        (first.dying?.txHash === undefined || saved?.txHash === first.dying.txHash) &&
        // F07 leaves nothing to resume, so there the app's own retry pays.
        resumed?.items.length === (found.state === null ? 0 : 1);
      // R5: the saved transaction is the one that pays, unless it was proven dead first.
      const paidBySaved = !saved || result?.evidence?.txHash === saved.txHash || result?.attempts[0]?.result?.code === "expired";
      const finished = paidBySaved && result?.state === "CONFIRMED" && (found?.state === null || resumed?.items[0]?.state === "CONFIRMED");
      report.check(`${label}: a new process found ${found ? (found.state ?? "nothing saved") : "?"} and finished it`, asLeft && finished, { found, resumed, result, error: second.error });
      healthy &&= asLeft;

      cases.push({ label, killed: first.dying, exit: { code: first.code, signal: first.signal }, found, resumed: resumed?.items, result });
      payments.push({ label, units, key: ledgerKey(mode, result?.evidence), txHash: result?.evidence?.txHash });
    }
  }
  report.observe("cases", cases);
  report.assume("killedProcess", healthy, "found state, saved transaction and resumed payments per case");
  await auditPayments(ctx, before, payments);
}

if (import.meta.main) {
  await main({
    name: "crash-recovery",
    needs: ["PAYER_SECRET", "PAYEE", "RECEIPT_CONTRACT"],
    tests: ["killedProcess"],
    scenario,
    help: `
crash-recovery: pays 10 small testnet payments, each from a process that is killed without cleanup.
The points, in classic and in receipt mode:
  F07 before-intent-saved   F08 after-intent-saved   F08 after-attempt-saved
  F09 after-send            F09 after-landing
A new process on the same SQLite file then finishes the payment, and Horizon must show it once.

Environment:
  PAYER_SECRET      secret key of a funded testnet account. Never printed or written.
  PAYEE             address (G...) of another existing testnet account.
  RECEIPT_CONTRACT  the receipt contract (C...); its ID is in evidence/receipt-contract-token.md.

Run from the repo root, after npm run build:  node scripts/live/crash-recovery.mjs
Writes evidence/live/crash-recovery-<timestamp>.json and ends with PASS or FAIL.
Pays about 1 XLM in all. Do not use either account elsewhere while it runs.
`,
  });
}
