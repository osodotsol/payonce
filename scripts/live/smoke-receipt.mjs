// Live smoke test, receipt mode: one key pays once, across a repeat and a second server.
// Command: node scripts/live/smoke-receipt.mjs
// Proves: A receipt-mode payment lands once; a second server and a direct repeat are refused.

import { randomBytes } from "node:crypto";
import { BASE_FEE, TransactionBuilder } from "@stellar/stellar-sdk";
import { checkSequence, horizonReaches, main, sends, stroops } from "./lib.mjs";

const ONE_XLM = 10_000_000n;

export async function scenario(ctx) {
  const { lib, report, calls, receiptContract } = ctx;
  const client = new lib.RpcClient({ rpcUrl: ctx.rpcUrl, networkPassphrase: ctx.passphrase, receiptContract, server: ctx.server });
  const server = (store) =>
    lib.createPayOnce({
      rpc: client, networkPassphrase: ctx.passphrase, store, signer: ctx.signer, mode: "receipt", receiptContract, ...ctx.engineOptions,
    });
  const payment = { key: `smoke-receipt:${ctx.runId}`, to: ctx.payee, asset: "native", amount: "1" };

  const token = ctx.nativeTokenId();
  const derived = lib.tokenContract("native", ctx.passphrase);
  report.check("the library and the Stellar CLI agree on the native token contract", token === derived, { token, derived });

  const missing = await client.readReceipt(ctx.payer, randomBytes(32));
  report.observe("readReceipt, missing key", missing);
  report.check("readReceipt gives null for an unknown key", missing === null, missing);

  const sequence = await checkSequence(ctx, client);
  const before = stroops(await ctx.horizon.account(ctx.payee));

  // ---------- Pay once ----------
  const storeA = new lib.MemoryStore();
  const serverA = server(storeA);
  const first = await serverA.pay(payment);
  report.state("server A, first pay", first);
  report.check("the payment is CONFIRMED", first.state === "CONFIRMED", first.reason);
  if (first.state !== "CONFIRMED") return;
  const { txHash, ledger, intentKey } = first.evidence;
  report.check("one transaction was sent", sends(calls).distinct === 1 && txHash !== null, sends(calls));
  if (!txHash) return;
  report.transaction(txHash, ledger, "SUCCESS");

  const lookup = await client.getTx(txHash);
  report.observe("getTx, SUCCESS", lookup);
  report.check("getTx says SUCCESS, txSuccess", lookup.status === "SUCCESS" && lookup.resultCode === "txSuccess", lookup);

  // ---------- The transaction that was assembled and sent ----------
  const attempt = storeA.attemptsOf(intentKey).at(-1);
  const tx = TransactionBuilder.fromXdr(attempt.signedXdr, ctx.passphrase);
  const bounds = { ledgerBounds: tx.ledgerBounds, expectedMaxLedger: attempt.maxLedger, timeBounds: tx.timeBounds };
  report.observe("ledger bounds of the assembled transaction", bounds);
  report.assume("ledgerBounds", tx.ledgerBounds?.maxLedger === attempt.maxLedger, bounds);

  // The last simulation before the first send is the one the transaction was assembled from.
  const simulated = calls.slice(0, calls.findIndex((c) => c.method === "sendTransaction")).findLast((c) => c.method === "simulateTransaction");
  const resourceFee = simulated?.response?.result?.minResourceFee;
  const inclusionFee = resourceFee === undefined ? null : Number(BigInt(tx.fee) - BigInt(resourceFee));
  const fees = { total: tx.fee, resourceFee, inclusionFee, baseFee: BASE_FEE };
  report.observe("fees of the assembled transaction", fees);
  report.assume("baseFee", lookup.status === "SUCCESS" && inclusionFee === Number(BASE_FEE), fees);

  // ---------- The receipt ----------
  const receipt = await client.readReceipt(ctx.payer, intentKey);
  report.observe("readReceipt, present key", receipt);
  const shape =
    receipt?.token === token && receipt.to === ctx.payee && receipt.amount === ONE_XLM.toString() && receipt.ledger === ledger;
  report.check("the receipt has the right token, recipient, amount and ledger", shape, receipt);
  report.assume("receiptShape", shape && missing === null, { present: receipt, missing });

  // ---------- Pay it again, three ways ----------
  const sentBefore = sends(calls).total;
  const second = await serverA.pay(payment);
  report.state("server A, same key again", second);
  report.check("paying the same key again sends nothing", second.evidence?.txHash === txHash && sends(calls).total === sentBefore, sends(calls));

  const storeB = new lib.MemoryStore();
  const other = await server(storeB).pay(payment);
  report.state("server B, separate store, same key", other);
  report.check("a second server ends CONFIRMED by the receipt", other.state === "CONFIRMED" && other.evidence?.resultCode === "receiptFound", other);
  report.check("the second server sends nothing", sends(calls).total === sentBefore && storeB.attemptsOf(intentKey).length === 0, sends(calls));

  // Go round the engine and ask the contract itself. This is only simulated, never signed or sent.
  let refusal = null;
  try {
    await lib.buildReceiptPayment(
      { payer: ctx.payer, to: ctx.payee, asset: "native", amount: ONE_XLM.toString(), receiptContract, key: intentKey },
      { networkPassphrase: ctx.passphrase, sequence: await client.accountSequence(ctx.payer), latestLedger: await client.latestLedger() },
      client,
    );
  } catch (e) {
    if (!(e instanceof lib.SimulationFailed)) throw e;
    refusal = { message: e.message, contractError: e.contractError };
  }
  report.observe("simulation error for a repeated pay", refusal);
  report.check("the contract refuses a repeated pay in simulation", refusal !== null);
  report.assume("simulationError", refusal?.contractError === 1, refusal);

  // ---------- Read the ledger itself, late enough that a second transfer would show ----------
  await horizonReaches(ctx, (await client.latestLedger()) + 2);
  const moved = stroops(await ctx.horizon.account(ctx.payee)) - before;
  report.check("Horizon: the payee received exactly 1 XLM", moved === ONE_XLM, { stroops: moved });
  const used = BigInt((await ctx.horizon.account(ctx.payer)).sequence) - sequence;
  report.check("Horizon: the payer used exactly one sequence number", used === 1n, { used });
}

if (import.meta.main) {
  await main({
    name: "smoke-receipt",
    needs: ["PAYER_SECRET", "PAYEE", "RECEIPT_CONTRACT"],
    scenario,
    help: `
smoke-receipt: pays 1 testnet XLM through the receipt contract, then tries the same key again from
the same server, from a second server with its own store, and directly in simulation. None may pay.

Environment:
  PAYER_SECRET      secret key of a funded testnet account. Never printed or written.
  PAYEE             address (G...) of another existing testnet account.
  RECEIPT_CONTRACT  the receipt contract (C...); its ID is in evidence/receipt-contract-token.md.

Needs the Stellar CLI on PATH. Run from the repo root, after npm run build:
  node scripts/live/smoke-receipt.mjs
Writes evidence/live/smoke-receipt-<timestamp>.json and ends with PASS or FAIL.
Each run uses a new key, so each run pays 1 XLM. Do not use either account elsewhere while it runs.
`,
  });
}
