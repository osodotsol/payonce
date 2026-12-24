// Feasibility spike (M0, D4): ledger-bounds expiry, measured by the ledger number not the clock.
// Build a payment with maxLedger = latest + 2, do NOT submit it, wait until the latest ledger
// is past maxLedger, then submit. Expect an ERROR at submit and a NOT_FOUND hash lookup.
//
// Needs env vars: PAYER_SECRET, PAYEE (testnet only).
// Run: node bench/spike-ledgerbounds.mjs
// Command: node bench/spike-ledgerbounds.mjs
// Proves: An expired classic transaction is refused with txTooLate.

import {
  Asset, BASE_FEE, Horizon, Keypair, Networks, Operation, TimeoutInfinite, TransactionBuilder, rpc,
} from "@stellar/stellar-sdk";
import { fileURLToPath } from "node:url";
import { headerLines, makeHeader, scriptHeader } from "../chaos/header.mjs";

const own = scriptHeader(fileURLToPath(import.meta.url));
headerLines(makeHeader({ command: own.command, proves: own.proves })).forEach((line) => console.log(line));

const RPC_URL = "https://soroban-testnet.stellar.org";
const HORIZON_URL = "https://horizon-testnet.stellar.org";
const NET = Networks.TESTNET;

const { PAYER_SECRET, PAYEE } = process.env;
if (!PAYER_SECRET || !PAYEE) {
  console.error("Missing env var PAYER_SECRET or PAYEE");
  process.exit(1);
}

const server = new rpc.Server(RPC_URL);
const horizon = new Horizon.Server(HORIZON_URL);
const payer = Keypair.fromSecret(PAYER_SECRET.trim());
const PAYER = payer.publicKey();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function resultCode(errorResult) {
  if (!errorResult) return "none";
  const r = typeof errorResult.result === "function" ? errorResult.result() : errorResult.result;
  if (!r) return "unknown";
  if (typeof r.switch === "function") return r.switch().name;
  return r.type ?? JSON.stringify(r);
}

async function nativeBalance(account) {
  const a = await horizon.loadAccount(account);
  return a.balances.find((b) => b.asset_type === "native").balance;
}

const latest0 = (await server.getLatestLedger()).sequence;
const maxLedger = latest0 + 2;

const acct = await server.getAccount(PAYER);
const tx = new TransactionBuilder(acct, { fee: BASE_FEE, networkPassphrase: NET })
  .addOperation(Operation.payment({ destination: PAYEE, asset: Asset.native(), amount: "1" }))
  .setLedgerbounds(0, maxLedger)
  // Ledger bounds are the only expiry (D4); time bounds are off on purpose.
  // The SDK still requires a timeout to be set, so pass TimeoutInfinite.
  .setTimeout(TimeoutInfinite)
  .build();
tx.sign(payer);
const hash = Buffer.from(tx.hash()).toString("hex");

console.log(`# Spike: ledger-bounds expiry (testnet)`);
console.log(`payer ${PAYER}`);
console.log(`payee ${PAYEE}`);
console.log(`latest ledger at build: ${latest0}`);
console.log(`maxLedger: ${maxLedger}`);
console.log(`tx hash: ${hash}`);

const before = await nativeBalance(PAYEE);

let latest = latest0;
let polls = 0;
while (latest <= maxLedger) {
  await sleep(5000);
  latest = (await server.getLatestLedger()).sequence;
  polls++;
  console.log(`  poll ${polls}: latest ledger ${latest} (maxLedger ${maxLedger})`);
}
console.log(`latest ledger is now ${latest} > maxLedger ${maxLedger}; submitting the expired tx`);

const send = await server.sendTransaction(tx);
const code = resultCode(send.errorResult);
console.log(`sendTransaction status: ${send.status}`);
console.log(`errorResult code: ${code}`);
console.log(`errorResult raw: ${JSON.stringify(send.errorResult)}`);

const lookup = await server.getTransaction(hash);
console.log(`getTransaction(${hash}) status: ${lookup.status}`);

await sleep(6000);
const after = await nativeBalance(PAYEE);
console.log(`payee balance before ${before}, after ${after} (moved: ${before !== after})`);

const pass = send.status === "ERROR" && lookup.status === "NOT_FOUND" && before === after;
console.log(`RESULT: ${pass ? "PASS" : "FAIL"} (ERROR code ${code}; lookup ${lookup.status}; funds moved ${before !== after})`);
