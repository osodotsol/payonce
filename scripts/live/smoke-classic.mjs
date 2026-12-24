// Live smoke test, classic mode: 1 XLM lands once, and paying the same key again sends nothing.
// Command: node scripts/live/smoke-classic.mjs
// Proves: A classic payment lands once; the same key again sends nothing.

import { checkSequence, horizonReaches, main, sends, stroops } from "./lib.mjs";

const ONE_XLM = 10_000_000n;

export async function scenario(ctx) {
  const { lib, report, calls } = ctx;
  const client = new lib.RpcClient({ rpcUrl: ctx.rpcUrl, networkPassphrase: ctx.passphrase, server: ctx.server });
  const engine = lib.createPayOnce({
    rpc: client, networkPassphrase: ctx.passphrase, store: new lib.MemoryStore(), signer: ctx.signer, mode: "classic", ...ctx.engineOptions,
  });
  const payment = { key: `smoke-classic:${ctx.runId}`, to: ctx.payee, asset: "native", amount: "1" };

  const sequence = await checkSequence(ctx, client);
  const before = stroops(await ctx.horizon.account(ctx.payee));

  const first = await engine.pay(payment);
  report.state("first pay", first);
  report.check("the payment is CONFIRMED", first.state === "CONFIRMED", first.reason);
  if (first.state !== "CONFIRMED") return;
  const { txHash, ledger } = first.evidence;
  report.transaction(txHash, ledger, "SUCCESS");
  report.check("one transaction was sent", sends(calls).distinct === 1, sends(calls));
  const lookup = await client.getTx(txHash);
  report.check("getTx says SUCCESS, txSuccess", lookup.status === "SUCCESS" && lookup.resultCode === "txSuccess", lookup);

  const sentBefore = sends(calls).total;
  const second = await engine.pay(payment);
  report.state("same key again", second);
  report.check("paying the same key again sends nothing", sends(calls).total === sentBefore, sends(calls));
  report.check("it returns the same transaction", second.state === "CONFIRMED" && second.evidence?.txHash === txHash);

  // Read the ledger itself, late enough that a second transfer would show.
  await horizonReaches(ctx, (await client.latestLedger()) + 2);
  const moved = stroops(await ctx.horizon.account(ctx.payee)) - before;
  report.check("Horizon: the payee received exactly 1 XLM", moved === ONE_XLM, { stroops: moved });
  const used = BigInt((await ctx.horizon.account(ctx.payer)).sequence) - sequence;
  report.check("Horizon: the payer used exactly one sequence number", used === 1n, { used });
}

if (import.meta.main) {
  await main({
    name: "smoke-classic",
    needs: ["PAYER_SECRET", "PAYEE"],
    scenario,
    help: `
smoke-classic: pays 1 testnet XLM in classic mode, then pays the same key again (must not send).

Environment:
  PAYER_SECRET   secret key of a funded testnet account. Never printed or written.
  PAYEE          address (G...) of another existing testnet account.

Run from the repo root, after npm run build:  node scripts/live/smoke-classic.mjs
Writes evidence/live/smoke-classic-<timestamp>.json and ends with PASS or FAIL.
Each run uses a new key, so each run pays 1 XLM. Do not use either account elsewhere while it runs.
`,
  });
}
