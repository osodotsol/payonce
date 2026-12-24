// Live expiry test: the network never receives the first transaction. PayOnce must prove it dead
// before it builds another one, and then pay once. Classic and receipt mode.
// Command: node scripts/live/expiry.mjs
// Proves: A transaction that never reached the network is proven dead before it is replaced (F06), in both modes.

import { startProxy } from "../../chaos/proxy/proxy.mjs";
import { instrument } from "../../chaos/points.mjs";
import { auditPayments, ledgerBefore, ledgerKey, main, xlm } from "./lib.mjs";

const SEED = 20261225;
/** Any other error, such as a used sequence number, would say nothing about expiry. */
const tooLate = (reply) => reply?.status === "ERROR" && reply.resultCode === "txTooLate";

export async function scenario(ctx) {
  const { lib, report, calls, receiptContract } = ctx;
  const direct = new lib.RpcClient({ rpcUrl: ctx.rpcUrl, networkPassphrase: ctx.passphrase, server: ctx.server });
  const before = await ledgerBefore(ctx);
  const payments = [];
  const dead = [];
  const refusals = [];

  for (const [i, mode] of ["classic", "receipt"].entries()) {
    const proxy = await startProxy({ upstream: ctx.rpcUrl, seed: SEED, rules: { sendTransaction: { dropRequest: 100 } }, log: ctx.artifact(`proxy-${mode}.jsonl`) });
    try {
      const store = new lib.MemoryStore();
      const client = new lib.RpcClient({
        rpcUrl: proxy.url, networkPassphrase: ctx.passphrase, receiptContract, server: ctx.connect(proxy.url, ctx.timeoutMs ?? 3000),
      });
      const signed = [];
      let forwardedWhileBlocked = null;
      let refusal = null;

      const reach = async (point, detail) => {
        if (point !== "before-send" || signed.includes(detail.signedXdr)) return;
        signed.push(detail.signedXdr);
        if (signed.length !== 2) return;
        // The first transaction is proven dead, or there would not be a second. Ask the real network
        // what it says to the dead one now: it is past its last ledger, so it cannot land.
        for (let tries = 0; tries < 5 && !refusal; tries++) {
          refusal = await direct.send(signed[0]).catch(() => null);
          if (!refusal) await ctx.sleep(1000);
        }
      };
      const onResult = (point, detail) => {
        if (point !== "after-attempt-result" || detail.n !== 1) return reach(point, detail);
        forwardedWhileBlocked = proxy.stats.methods.sendTransaction.forwarded;
        proxy.setRules({});
      };
      const wrapped = instrument({ store, rpc: client, reach: onResult });
      const engine = lib.createPayOnce({
        ...wrapped, networkPassphrase: ctx.passphrase, signer: ctx.signer, mode, receiptContract, ledgerWindow: 5, ...ctx.engineOptions,
      });

      const units = 1_000_001n + BigInt(i);
      const result = await engine.pay({ key: `expiry:${mode}:${ctx.runId}`, to: ctx.payee, asset: "native", amount: xlm(units) });
      report.state(`${mode} pay`, result);
      report.check(`${mode}: the payment ends CONFIRMED`, result.state === "CONFIRMED", result);
      const attempts = result.evidence ? store.attemptsOf(result.evidence.intentKey) : [];
      const [first] = attempts;
      report.observe(`${mode} attempts`, attempts.map(({ n, txHash, builtAtLedger, maxLedger, result: r }) => ({ n, txHash, builtAtLedger, maxLedger, result: r })));

      report.check(`${mode}: the proxy never forwarded the first transaction before it was proven dead`, forwardedWhileBlocked === 0, { forwardedWhileBlocked, stats: proxy.stats });
      const looks = calls
        .filter((c) => c.method === "getTransaction" && c.params.hash === first?.txHash && c.response?.result?.status === "NOT_FOUND")
        .map((c) => c.response.result.latestLedger)
        .filter((ledger) => ledger > first.maxLedger);
      const proven = first?.result?.code === "expired" && new Set(looks).size >= 2 && attempts.length >= 2;
      report.check(`${mode}: it was replaced only after two NOT_FOUND looks past its last ledger`, proven, { maxLedger: first?.maxLedger, looks, attempts: attempts.length });
      dead.push(proven);

      report.observe(`${mode}, reply to an expired transaction`, refusal);
      report.check(`${mode}: the network refuses the expired transaction (${refusal?.resultCode ?? refusal?.status ?? "no reply"})`, tooLate(refusal), refusal);
      refusals.push(refusal);
      payments.push({ label: `the ${mode} payment`, units, key: ledgerKey(mode, result.evidence), txHash: result.evidence?.txHash });
    } finally {
      await proxy.stop();
    }
  }
  report.assume("provenDead", dead.every(Boolean), dead);
  report.assume("expiredRefused", refusals.every(tooLate), refusals);
  await auditPayments(ctx, before, payments);
}

if (import.meta.main) {
  await main({
    name: "expiry",
    needs: ["PAYER_SECRET", "PAYEE", "RECEIPT_CONTRACT"],
    tests: ["provenDead", "expiredRefused"],
    scenario,
    help: `
expiry: a local proxy loses every sendTransaction, so the first transaction can only expire. PayOnce
must prove it dead (two NOT_FOUND looks past its last ledger), build a new one, and pay once. The
proxy is switched off for the second transaction. Runs in classic and in receipt mode, and records
the error the network gives for an expired transaction.

Environment:
  PAYER_SECRET      secret key of a funded testnet account. Never printed or written.
  PAYEE             address (G...) of another existing testnet account.
  RECEIPT_CONTRACT  the receipt contract (C...); its ID is in evidence/receipt-contract-token.md.

Run from the repo root, after npm run build:  node scripts/live/expiry.mjs
Writes evidence/live/expiry-<timestamp>.json, the proxy's logs next to it, and ends with PASS or FAIL.
Pays about 0.2 XLM in all. Do not use either account elsewhere while it runs.
`,
  });
}
