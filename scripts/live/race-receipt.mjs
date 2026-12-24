// Live race: two processes with separate SQLite files pay the same key at the same moment through the
// receipt contract. Only one may pay, and both must end CONFIRMED.
// Command: node scripts/live/race-receipt.mjs
// Proves: Two processes with separate stores pay one key at once: both confirm, one transfer; the fee of the blocked duplicate is recorded.

import { join } from "node:path";
import { startWorker } from "../../chaos/run-worker.mjs";
import { auditPayments, ledgerBefore, ledgerKey, main, retry, stroops, xlm } from "./lib.mjs";

/**
 * Two servers of one payer read the same sequence number, so usually the network itself takes only
 * one of their transactions and the contract is never asked. The second race removes that
 * protection: server B builds on the next sequence number, so both transactions are valid.
 */
const RACES = [
  { name: "same sequence number", holdAt: "start", offsetB: 0 },
  { name: "both transactions valid", holdAt: "before-send", offsetB: 1 },
];

export async function scenario(ctx) {
  const { report } = ctx;
  const client = new ctx.lib.RpcClient({ rpcUrl: ctx.rpcUrl, networkPassphrase: ctx.passphrase, receiptContract: ctx.receiptContract, server: ctx.server });
  const before = await ledgerBefore(ctx);
  const payments = [];
  let blocked = null;

  for (const [i, race] of RACES.entries()) {
    const units = 1_000_001n + BigInt(i);
    const payment = { key: `race:${i + 1}:${ctx.runId}`, to: ctx.payee, asset: "native", amount: xlm(units) };
    const start = (server, sequenceOffset) =>
      startWorker(
        {
          library: ctx.library, rpcUrl: ctx.rpcUrl, timeoutMs: ctx.timeoutMs ?? 15_000, mode: "receipt", receiptContract: ctx.receiptContract,
          dbFile: join(ctx.workDir, `race${i + 1}-${server}.sqlite`), events: join(ctx.workDir, `race${i + 1}-${server}.jsonl`),
          action: "pay", payment, holdAt: race.holdAt, sequenceOffset, engine: { ledgerWindow: 15, ...ctx.engineOptions },
        },
        { env: ctx.workerEnv },
      );
    const workers = { A: start("A", 0), B: start("B", race.offsetB) };
    await Promise.all([workers.A.ready, workers.B.ready]);
    workers.A.release();
    workers.B.release();
    const [a, b] = await Promise.all([workers.A.done, workers.B.done]);
    for (const [server, w] of [["A", a], ["B", b]]) ctx.calls.push(...w.calls.map((c) => ({ ...c, worker: `${race.name}, server ${server}` })));

    const outcome = ({ result, error }) => ({ state: result?.state, evidence: result?.evidence, attempts: result?.attempts, error });
    report.observe(`race ${i + 1}, ${race.name}`, { payment, A: outcome(a), B: outcome(b) });
    const both = [a, b].every((w) => w.result?.state === "CONFIRMED");
    report.check(`race ${i + 1} (${race.name}): both servers end CONFIRMED`, both, { A: outcome(a), B: outcome(b) });
    const evidence = a.result?.evidence ?? b.result?.evidence;
    payments.push({ label: `race ${i + 1} (${race.name})`, units, key: ledgerKey("receipt", evidence), txHash: a.result?.evidence?.txHash ?? b.result?.evidence?.txHash });
    if (race.offsetB) blocked = { txHash: b.result?.attempts?.[0]?.txHash, settledBy: b.result?.evidence?.resultCode };
  }

  const operations = await auditPayments(ctx, before, payments);

  // ---------- The blocked duplicate of the second race, read from the ledger ----------
  // The blocked transaction can be a moment behind the receipt that settled the payment (the fake ledger
  // has the same lag as RPC nodes). Wait until it is visible; if it is still NOT_FOUND 20 ledgers on
  // (its validity window is 15), it never landed.
  let lookup = null;
  if (blocked?.txHash) {
    const start = await retry(ctx, () => client.latestLedger());
    for (;;) {
      lookup = await retry(ctx, () => client.getTx(blocked.txHash));
      if (lookup.status !== "NOT_FOUND" || (await retry(ctx, () => client.latestLedger())) > start + 20) break;
      await ctx.sleep(1000);
    }
  }
  const failed = lookup?.status === "FAILED";
  const settled = failed && blocked.settledBy === "receiptFound";
  report.check("the blocked duplicate reached the ledger and FAILED", failed, { ...blocked, lookup });
  report.assume("blockedDuplicate", settled, { ...blocked, lookup });
  if (!failed) return;

  const onHorizon = await ctx.horizon.transaction(blocked.txHash);
  // Checked against the balance: what the payer lost, less what was paid, must be the fees.
  const spent = stroops(before.payer) - stroops(await ctx.horizon.account(ctx.payer));
  const paid = payments.reduce((sum, p) => sum + p.units, 0n);
  let fees = 0n;
  for (const hash of new Set(operations.map((o) => o.hash))) fees += BigInt((await ctx.horizon.transaction(hash)).fee_charged);
  const fee = { hash: blocked.txHash, ledger: lookup.ledger, resultCode: lookup.resultCode, feeCharged: onHorizon?.fee_charged, maxFee: onHorizon?.max_fee, allFeesByHorizon: fees, allFeesByBalance: spent - paid };
  report.observe("the blocked duplicate", fee);
  report.check(`the blocked duplicate moved no money and cost ${fee.feeCharged} stroops (${lookup.resultCode})`, onHorizon?.successful === false && fees === spent - paid, fee);
  report.assume("blockedFee", BigInt(fee.feeCharged ?? 0) > 0n && fees === spent - paid, fee);
}

if (import.meta.main) {
  await main({
    name: "race-receipt",
    needs: ["PAYER_SECRET", "PAYEE", "RECEIPT_CONTRACT"],
    tests: ["blockedDuplicate", "blockedFee"],
    scenario,
    help: `
race-receipt: two processes, each with its own SQLite file, pay one key at the same moment through the
receipt contract. It races twice: once as two ordinary servers, and once with server B on the next
sequence number, so that both transactions are valid and only the contract can stop the second one.
Records the blocked transaction's hash, result and the fee it was charged.

Environment:
  PAYER_SECRET      secret key of a funded testnet account. Never printed or written.
  PAYEE             address (G...) of another existing testnet account.
  RECEIPT_CONTRACT  the receipt contract (C...); its ID is in evidence/receipt-contract-token.md.

Run from the repo root, after npm run build:  node scripts/live/race-receipt.mjs
Writes evidence/live/race-receipt-<timestamp>.json and ends with PASS or FAIL.
Pays about 0.2 XLM in all. Do not use either account elsewhere while it runs.
`,
  });
}
