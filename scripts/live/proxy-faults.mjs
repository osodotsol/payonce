// Live fault test: a batch of five payments per mode through a proxy that loses replies, answers 503
// and turns every "sent" into "try again later". The ledger must show each payment once.
// Command: node scripts/live/proxy-faults.mjs
// Proves: Ten payments through lost replies, 503s and false TRY_AGAIN_LATER replies, each made once (F01, F02).

import { startProxy } from "../../chaos/proxy/proxy.mjs";
import { auditPayments, ledgerBefore, ledgerKey, main, xlm } from "./lib.mjs";

const SEED = 20261225;
const FAULTS = { dropReply: 30, http5xx: 10 };
const RULES = {
  "*": FAULTS,
  sendTransaction: { ...FAULTS, rewriteSendStatus: { PENDING: "TRY_AGAIN_LATER", DUPLICATE: "TRY_AGAIN_LATER" } },
};
const BATCH = 5;

export async function scenario(ctx) {
  const { lib, report, receiptContract } = ctx;
  const before = await ledgerBefore(ctx);
  const payments = [];
  report.observe("faults", { seed: SEED, rules: RULES });

  for (const mode of ["classic", "receipt"]) {
    const proxy = await startProxy({ upstream: ctx.rpcUrl, seed: `${SEED}:${mode}`, rules: RULES, log: ctx.artifact(`proxy-${mode}.jsonl`) });
    try {
      const store = new lib.MemoryStore();
      const client = new lib.RpcClient({
        rpcUrl: proxy.url, networkPassphrase: ctx.passphrase, receiptContract, server: ctx.connect(proxy.url, ctx.timeoutMs ?? 3000),
      });
      const engine = lib.createPayOnce({
        rpc: client, networkPassphrase: ctx.passphrase, store, signer: ctx.signer, mode, receiptContract, pollMs: 500, ...ctx.engineOptions,
      });
      const batch = Array.from({ length: BATCH }, (_, i) => {
        const units = 1_000_001n + BigInt(payments.length + i);
        return { units, payment: { key: `faults:${mode}:${i + 1}:${ctx.runId}`, to: ctx.payee, asset: "native", amount: xlm(units) } };
      });

      const items = await engine.payBatch(batch.map((b) => b.payment));
      // Enough failures in a row make pay() give up and leave the payment open, for resume().
      const gaveUp = items.filter((i) => i.error).map((i) => ({ key: i.key, error: String(i.error) }));
      for (let round = 0; round < 5 && store.listOpen().length > 0; round++) await engine.resume();
      report.observe(`${mode}: payments that needed resume()`, gaveUp);

      const results = batch.map((b) => engine.status(b.payment.key));
      const confirmed = results.filter((r) => r?.state === "CONFIRMED").length;
      report.check(`${mode}: all ${BATCH} payments end CONFIRMED`, confirmed === BATCH, { results, gaveUp });
      report.observe(`${mode} transactions built per payment`, results.map((r) => (r?.evidence ? store.attemptsOf(r.evidence.intentKey).length : null)));

      const { stats } = proxy;
      report.observe(`${mode}, what the proxy did`, stats);
      report.check(`${mode}: the proxy lost replies and gave 503s (${stats.dropReply} and ${stats.http5xx}, and falsified ${stats.rewritten} send replies)`, stats.dropReply > 0 && stats.http5xx > 0, stats);
      batch.forEach((b, i) =>
        payments.push({ label: `${mode} payment ${i + 1}`, units: b.units, key: ledgerKey(mode, results[i]?.evidence), txHash: results[i]?.evidence?.txHash }),
      );
    } finally {
      await proxy.stop();
    }
  }
  const operations = await auditPayments(ctx, before, payments);
  report.assume("lostReplies", payments.length === 2 * BATCH && operations.filter((o) => o.successful).length === payments.length, {
    payments: payments.length, successful: operations.filter((o) => o.successful).length,
  });
}

if (import.meta.main) {
  await main({
    name: "proxy-faults",
    needs: ["PAYER_SECRET", "PAYEE", "RECEIPT_CONTRACT"],
    tests: ["lostReplies"],
    scenario,
    help: `
proxy-faults: pays a batch of 5 in classic and 5 in receipt mode through a local proxy that loses 30%
of all replies, answers 10% of all calls with 503, and reports every accepted send as
TRY_AGAIN_LATER. The faults come from a fixed seed. Horizon must show every payment exactly once.

Environment:
  PAYER_SECRET      secret key of a funded testnet account. Never printed or written.
  PAYEE             address (G...) of another existing testnet account.
  RECEIPT_CONTRACT  the receipt contract (C...); its ID is in evidence/receipt-contract-token.md.

Run from the repo root, after npm run build:  node scripts/live/proxy-faults.mjs
Writes evidence/live/proxy-faults-<timestamp>.json, the proxy's logs next to it, and ends with PASS or
FAIL. Pays about 1 XLM in all. Do not use either account elsewhere while it runs.
`,
  });
}
