// Live test of a payout in an issued asset: TUSD, a USDC-style test token we issued. The payout console is killed in the
// middle of a list of 20 and started again. Pass rules: evidence/PROTOCOL-token.txt.
// Command: node scripts/live/token-kill.mjs
// Proves: The payout console, killed in the middle of 20 payments in a USDC-style test token we issued (TUSD) and started again, pays each recipient the exact amount once, counted from Horizon, and every payment has its receipt.

import { Asset, Keypair, Operation, TimeoutInfinite, TransactionBuilder, Account, StrKey } from "@stellar/stellar-sdk";
import { createAccounts, patiently } from "../../chaos/accounts.mjs";
import { getJson, units } from "../../chaos/audit/audit.mjs";
import { writeSums } from "../evidence-sums.mjs";
import { dryRun, scenario as payAndKill } from "./console-kill.mjs";
import { main, retry, xlm } from "./lib.mjs";

const CODE = "TUSD";
const LABEL = "TUSD, a USDC-style test token we issued. It is not USDC and is worth nothing";
const MINTED = "1000.0000000";
/** A transaction takes 20 signatures at most, and the payer's is one of them. */
const TRUSTLINES_AT_ONCE = 10;

/** Send one transaction of the payer's and wait for the ledger's answer. Built again only once the first one can no longer land. */
async function land(ctx, client, operations, signers, { contract = false } = {}) {
  const pause = ctx.watchMs ?? 1000;
  const read = (what) => patiently(what, pause);
  for (let round = 0; round < 5; round++) {
    const sequence = await read(() => client.accountSequence(ctx.payer));
    const maxLedger = (await read(() => client.latestLedger())) + 12;
    const builder = new TransactionBuilder(new Account(ctx.payer, sequence), { fee: "200", networkPassphrase: ctx.passphrase });
    for (const o of operations) builder.addOperation(o);
    let tx = builder.setLedgerbounds(0, maxLedger).setTimeout(TimeoutInfinite).build();
    if (contract) tx = await read(() => ctx.server.prepareTransaction(tx));
    if (tx.ledgerBounds?.maxLedger !== maxLedger) throw new Error("the transaction lost its ledger bounds");
    tx.sign(ctx.keypair, ...signers);
    const hash = Buffer.from(tx.hash()).toString("hex");
    for (;;) {
      await client.send(tx.toXdr()).catch(() => undefined);
      await ctx.sleep(pause);
      const seen = await read(() => client.getTx(hash));
      if (seen.status === "FAILED") throw new Error(`setting up the token failed: ${seen.resultCode} (${hash})`);
      if (seen.status === "SUCCESS") {
        ctx.report.transaction(hash, seen.ledger, "SUCCESS");
        return { hash, ledger: seen.ledger };
      }
      if (seen.latestLedger > maxLedger + 1) break;
    }
  }
  throw new Error("setting up the token: no transaction landed; the network may be congested");
}

export async function scenario(ctx) {
  const { report } = ctx;
  if (!StrKey.isValidContract(ctx.receiptContract ?? "")) throw new Error("token-kill needs receipt mode: RECEIPT_CONTRACT is not set");
  const issuer = Keypair.random(); // only ever in this process's memory
  const tusd = new Asset(CODE, issuer.publicKey());
  const asset = `${CODE}:${issuer.publicKey()}`;
  const contract = tusd.contractId(ctx.passphrase);

  /** Issuer, trustlines, 1,000 TUSD for the payer, and the token's contract. The recipients' keys are needed for their trustlines. */
  async function prepare(client, recipients) {
    ctx.say(`  ..   issuing ${LABEL}`);
    for (const hash of await createAccounts({ client, funder: ctx.keypair, pollMs: ctx.watchMs ?? 1000 }, [{ address: issuer.publicKey(), amount: "2" }])) {
      report.transaction(hash, (await patiently(() => client.getTx(hash), 1000)).ledger, "SUCCESS");
    }
    await land(ctx, client, [Operation.changeTrust({ asset: tusd })], []);
    for (let i = 0; i < recipients.length; i += TRUSTLINES_AT_ONCE) {
      const some = recipients.slice(i, i + TRUSTLINES_AT_ONCE);
      await land(ctx, client, some.map((r) => Operation.changeTrust({ asset: tusd, source: r.address })), some.map((r) => r.keypair));
    }
    const minted = await land(ctx, client, [Operation.payment({ source: issuer.publicKey(), destination: ctx.payer, asset: tusd, amount: MINTED })], [issuer]);
    const deployed = await land(ctx, client, [Operation.createStellarAssetContract({ asset: tusd })], [], { contract: true });
    report.observe("token", { label: LABEL, asset, issuer: issuer.publicKey(), contract, minted: MINTED, mintedBy: minted.hash, contractCreatedBy: deployed.hash });
    ctx.say(`  ..   ${CODE} is ready; its contract is ${contract}`);
    return deployed.ledger;
  }

  const amountOf = (i) => `10.${String(i + 1).padStart(7, "0")}`;
  const { rows, payments } = await payAndKill({ ...ctx, token: { name: "token-kill", unit: CODE, asset, startingBalance: "2", amountOf, prepare } });

  // R7. The last count has waited for Horizon already.
  const held = async (account) => (await getJson(`${ctx.horizonUrl}/accounts/${account}`))?.balances.find((b) => b.asset_code === CODE && b.asset_issuer === issuer.publicKey())?.balance ?? null;
  const balances = [];
  for (const r of rows) balances.push({ recipient: r.recipient, expected: r.amount, balance: await held(r.recipient) });
  const total = rows.reduce((sum, r) => sum + units(r.amount), 0n);
  const payer = { expected: xlm(units(MINTED) - total), balance: await held(ctx.payer) };
  report.observe("TUSD balances on Horizon", { payer, recipients: balances });
  const wrong = [payer, ...balances].filter((b) => b.balance !== b.expected);
  report.check(`R7: on Horizon, every recipient holds exactly the ${CODE} of its row, and the payer exactly the rest`, wrong.length === 0, wrong);

  // R8. Read from the contract. No payment is counted from these.
  const reader = new ctx.lib.RpcClient({ rpcUrl: ctx.rpcUrl, networkPassphrase: ctx.passphrase, receiptContract: ctx.receiptContract, server: ctx.server });
  const receipts = [];
  for (const [i, r] of rows.entries()) receipts.push({ id: r.id, key: r.key, receipt: await retry(ctx, () => reader.readReceipt(ctx.payer, new Uint8Array(Buffer.from(r.key, "hex")))), landedIn: payments[i].payments[0]?.ledger ?? null });
  report.observe("receipts in the contract", receipts);
  const fits = ({ receipt, landedIn }, i) => receipt?.token === contract && receipt.to === rows[i].recipient && receipt.amount === units(rows[i].amount).toString() && receipt.ledger === landedIn;
  report.check(`R8: the receipt contract holds a receipt for each of the ${rows.length} rows, with this token, recipient, amount and ledger`, receipts.length > 0 && receipts.every(fits), receipts.filter((r, i) => !fits(r, i)));
}

/** Any valid address will do: the pretend ledger plays the receipt contract itself. */
const PRETEND_CONTRACT = StrKey.encodeContract(Buffer.alloc(32, 7));

if (import.meta.main && process.argv.includes("--dry-run")) await dryRun({ name: "token-kill", run: scenario, receiptContract: PRETEND_CONTRACT });
else if (import.meta.main) {
  const report = await main({
    name: "token-kill",
    needs: ["PAYER_SECRET", "RECEIPT_CONTRACT"],
    tests: [],
    scenario,
    help: `
token-kill: issues TUSD, a USDC-style test token, pays 20 new testnet accounts in it with the payout console, kills
the console's process in the middle, starts it again, and counts on Horizon how often each account was paid.
Pass rules, fixed before any run: evidence/PROTOCOL-token.txt.

Environment:
  PAYER_SECRET      secret key of a funded testnet account. Never printed or written.
  RECEIPT_CONTRACT  the receipt contract (C...). Required: this run is in receipt mode.

Run from the repo root, after npm run build:  node scripts/live/token-kill.mjs
Writes evidence/live/token-kill-<timestamp>.json, refreshes the checksums, and ends with PASS or FAIL.
Puts about 42 XLM into the new accounts, and pays fees. The token itself costs nothing.
Do not use the payer elsewhere while it runs.

  --dry-run   the same on a pretend ledger, without a key and without a report
`,
  });
  if (report) console.log(`  evidence/SHA256SUMS written (${writeSums().length} files)`);
}
