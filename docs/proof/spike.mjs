// Feasibility spike: exactly-once payments on Stellar testnet.
// Needs env vars: PAYER_SECRET, PAYEE, CONTRACT_ID, XLM_SAC
import crypto from "node:crypto";
import {
  Keypair, Networks, TransactionBuilder, Operation, Asset, BASE_FEE,
  rpc, Horizon, Contract, Address, nativeToScVal, xdr,
} from "@stellar/stellar-sdk";

const RPC_URL = "https://soroban-testnet.stellar.org";
const HORIZON_URL = "https://horizon-testnet.stellar.org";
const NET = Networks.TESTNET;

const { PAYER_SECRET, PAYEE, CONTRACT_ID, XLM_SAC } = process.env;
for (const [k, v] of Object.entries({ PAYER_SECRET, PAYEE, CONTRACT_ID, XLM_SAC })) {
  if (!v) { console.error(`Missing env var ${k}`); process.exit(1); }
}

const server = new rpc.Server(RPC_URL);
const horizon = new Horizon.Server(HORIZON_URL);
const payer = Keypair.fromSecret(PAYER_SECRET.trim());
const PAYER = payer.publicKey();
const results = [];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function stroops(account) {
  const a = await horizon.loadAccount(account);
  const b = a.balances.find((x) => x.asset_type === "native");
  return BigInt(Math.round(parseFloat(b.balance) * 1e7));
}

async function waitFor(hash, ms = 90_000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    const r = await server.getTransaction(hash);
    if (r.status !== "NOT_FOUND") return r;
    await sleep(1500);
  }
  return { status: "TIMEOUT" };
}

// SDK 17.4 exposes result codes as plain objects ({ type: "tx_too_late" }); older versions use switch().
function resultCode(er) {
  if (!er) return "none";
  const r = typeof er.result === "function" ? er.result() : er.result;
  if (!r) return "unknown";
  if (typeof r.switch === "function") return r.switch().name;
  return r.type ?? JSON.stringify(r);
}

function record(name, pass, detail) {
  results.push({ name, pass, detail });
  console.log(`${pass ? "PASS" : "FAIL"}  ${name}\n      ${detail}\n`);
}

function payTx(account, keyBytes) {
  const c = new Contract(CONTRACT_ID);
  return new TransactionBuilder(account, { fee: BASE_FEE, networkPassphrase: NET })
    .addOperation(c.call(
      "pay",
      Address.fromString(PAYER).toScVal(),
      Address.fromString(XLM_SAC).toScVal(),
      Address.fromString(PAYEE).toScVal(),
      nativeToScVal(10_000_000n, { type: "i128" }), // 1 XLM
      xdr.ScVal.scvBytes(keyBytes),
    ))
    .setTimeout(180)
    .build();
}

// ---------- Test 1: resending the same signed transaction pays once ----------
async function test1() {
  const acct = await server.getAccount(PAYER);
  const tx = new TransactionBuilder(acct, { fee: BASE_FEE, networkPassphrase: NET })
    .addOperation(Operation.payment({ destination: PAYEE, asset: Asset.native(), amount: "1" }))
    .setTimeout(120).build();
  tx.sign(payer);
  const hash = tx.hash().toString("hex");
  const before = await stroops(PAYEE);
  const statuses = [];
  for (let i = 0; i < 4; i++) { statuses.push((await server.sendTransaction(tx)).status); await sleep(300); }
  const res = await waitFor(hash);
  for (let i = 0; i < 2; i++) { statuses.push((await server.sendTransaction(tx)).status); await sleep(500); }
  await sleep(6000);
  const diff = (await stroops(PAYEE)) - before;
  record("Resend same signed tx 6 times", res.status === "SUCCESS" && diff === 10_000_000n,
    `tx ${hash} -> ${res.status}; send statuses ${statuses.join(",")}; payee received ${Number(diff) / 1e7} XLM (expected 1)`);
}

// ---------- Test 2: an expired, never-landed tx is detected; rebuild pays once ----------
async function test2() {
  const acct = await server.getAccount(PAYER);
  const tx = new TransactionBuilder(acct, { fee: BASE_FEE, networkPassphrase: NET })
    .addOperation(Operation.payment({ destination: PAYEE, asset: Asset.native(), amount: "1" }))
    .setTimeout(5).build();
  tx.sign(payer);
  const hash = tx.hash().toString("hex");
  await sleep(15_000); // let it expire without sending (simulates "never got out")
  const send = await server.sendTransaction(tx);
  const code = resultCode(send.errorResult);
  const lookup = await server.getTransaction(hash);
  const detected = send.status === "ERROR" && ["tx_too_late", "txTooLate"].includes(code) && lookup.status === "NOT_FOUND";
  record("Expired tx detected as never landed", detected,
    `send status ${send.status}, code ${code}, lookup ${lookup.status}`);

  const before = await stroops(PAYEE);
  const acct2 = await server.getAccount(PAYER);
  const tx2 = new TransactionBuilder(acct2, { fee: BASE_FEE, networkPassphrase: NET })
    .addOperation(Operation.payment({ destination: PAYEE, asset: Asset.native(), amount: "1" }))
    .setTimeout(120).build();
  tx2.sign(payer);
  await server.sendTransaction(tx2);
  const res = await waitFor(tx2.hash().toString("hex"));
  await sleep(6000);
  const diff = (await stroops(PAYEE)) - before;
  record("Rebuilt tx after expiry pays exactly once", res.status === "SUCCESS" && diff === 10_000_000n,
    `rebuilt tx -> ${res.status}; payee received ${Number(diff) / 1e7} XLM (expected 1)`);
}

// ---------- Test 3: receipt contract blocks a second payment with the same key ----------
async function test3() {
  const key = crypto.randomBytes(32);
  const before = await stroops(PAYEE);

  // Two different transactions for the same payment key, both prepared BEFORE either lands
  // (models two servers racing).
  const base = await server.getAccount(PAYER);
  const a = await server.prepareTransaction(payTx(base, key)); // seq n+1
  const b = await server.prepareTransaction(payTx(base, key)); // seq n+2
  a.sign(payer); b.sign(payer);

  await server.sendTransaction(a);
  const ra = await waitFor(a.hash().toString("hex"));
  const sb = await server.sendTransaction(b);
  const rb = sb.status === "ERROR" ? { status: "REJECTED_AT_SUBMIT" } : await waitFor(b.hash().toString("hex"));

  // A third attempt, freshly built, should fail in simulation.
  let simBlocked = false; let simMsg = "";
  try {
    const fresh = await server.getAccount(PAYER);
    await server.prepareTransaction(payTx(fresh, key));
  } catch (e) { simBlocked = true; simMsg = String(e.message || e).slice(0, 160); }

  await sleep(6000);
  const diff = (await stroops(PAYEE)) - before;
  record("Two racing txs, same key: only one pays", ra.status === "SUCCESS" && rb.status !== "SUCCESS" && diff === 10_000_000n,
    `tx A ${a.hash().toString("hex")} -> ${ra.status}; tx B ${b.hash().toString("hex")} -> ${rb.status}; payee received ${Number(diff) / 1e7} XLM (expected 1)`);
  record("Fresh retry with same key blocked before sending", simBlocked,
    simBlocked ? `simulation refused: ${simMsg}` : "simulation unexpectedly succeeded");
}

(async () => {
  console.log(`Payer ${PAYER}\nPayee ${PAYEE}\nContract ${CONTRACT_ID}\n`);
  for (const t of [test1, test2, test3]) {
    try { await t(); } catch (e) { record(t.name, false, `crashed: ${e.message || e}`); }
  }
  const passed = results.filter((r) => r.pass).length;
  console.log(`RESULT: ${passed}/${results.length} checks passed`);
})();
