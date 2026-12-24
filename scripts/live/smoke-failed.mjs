// Live smoke test of a real on-chain failure: a classic payment to an account that does not exist.
// Command: node scripts/live/smoke-failed.mjs
// Proves: A payment that fails on the ledger stops with a plain reason and is never rebuilt.

import { Keypair } from "@stellar/stellar-sdk";
import { checkSequence, horizonReaches, main, sends } from "./lib.mjs";

export async function scenario(ctx) {
  const { lib, report, calls } = ctx;
  const client = new lib.RpcClient({ rpcUrl: ctx.rpcUrl, networkPassphrase: ctx.passphrase, server: ctx.server });
  const store = new lib.MemoryStore();
  const engine = lib.createPayOnce({
    rpc: client, networkPassphrase: ctx.passphrase, store, signer: ctx.signer, mode: "classic", ...ctx.engineOptions,
  });

  // A fresh address. Its secret key is dropped at once; nothing is meant to arrive there.
  const to = Keypair.random().publicKey();
  report.observe("destination that does not exist", to);
  report.check("Horizon: the destination does not exist", (await ctx.horizon.account(to)) === null);
  const sequence = await checkSequence(ctx, client);

  const payment = { key: `smoke-failed:${ctx.runId}`, to, asset: "native", amount: "1" };
  const first = await engine.pay(payment);
  report.state("pay", first);
  report.check("the payment ends in NEEDS_ATTENTION", first.state === "NEEDS_ATTENTION", first);
  report.check("the reason is in plain words", /recipient account does not exist/.test(first.reason ?? ""), first.reason);

  const txHash = first.evidence?.txHash;
  report.check("a transaction reached the ledger", Boolean(txHash), first.evidence);
  if (!txHash) return;
  const lookup = await client.getTx(txHash);
  report.observe("getTx, FAILED", lookup);
  report.transaction(txHash, lookup.ledger, lookup.status);
  report.check("getTx says FAILED", lookup.status === "FAILED", lookup);
  report.assume("failedDecode", lookup.status === "FAILED" && lookup.resultCode === "paymentNoDestination", lookup);

  const sentBefore = sends(calls).total;
  const second = await engine.pay(payment);
  report.state("same key again", second);
  const resumed = await engine.resume();
  report.check("pay again and resume() send nothing", resumed.length === 0 && sends(calls).total === sentBefore, sends(calls));
  const attempts = store.attemptsOf(first.evidence.intentKey).length;
  report.check("no second transaction was built", attempts === 1 && sends(calls).distinct === 1, { attempts, ...sends(calls) });

  // Read the ledger itself, late enough that a second transaction would show.
  await horizonReaches(ctx, (await client.latestLedger()) + 2);
  const used = BigInt((await ctx.horizon.account(ctx.payer)).sequence) - sequence;
  report.check("Horizon: the payer used exactly one sequence number", used === 1n, { used });
  report.check("Horizon: the destination still does not exist", (await ctx.horizon.account(to)) === null);
}

if (import.meta.main) {
  await main({
    name: "smoke-failed",
    needs: ["PAYER_SECRET"],
    scenario,
    help: `
smoke-failed: tries to pay 1 testnet XLM to a new address that was never funded. The transaction
must fail on the ledger, the payment must stop with a clear reason, and nothing may be sent again.
PASS means it failed the right way. It costs only the network fee.

Environment:
  PAYER_SECRET   secret key of a funded testnet account. Never printed or written.

Run from the repo root, after npm run build:  node scripts/live/smoke-failed.mjs
Writes evidence/live/smoke-failed-<timestamp>.json and ends with PASS or FAIL.
Do not use the payer account elsewhere while it runs.
`,
  });
}
