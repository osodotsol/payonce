// Ask for the same payment twice. It is paid once. Stellar testnet, no key needed.
// Command: npm run example:pay-twice
// Everything PayOnce is in payTwice(). The helpers below it only make test accounts and count on Horizon.

import { setDefaultAutoSelectFamilyAttemptTimeout } from "node:net";
import { Networks } from "@stellar/stellar-sdk";
import { RpcClient, SqliteStore, createPayOnce } from "payonce";
import { friendbotAccount, patiently } from "../chaos/accounts.mjs";
import { getJson, readOperations, transfersOf } from "../chaos/audit/audit.mjs";

const networkPassphrase = Networks.TESTNET;
const receiptContract = "CCK7RB24JOGQBAPK6UHJOZ7I7YZWXAORWHSSWI3O3HZITCRMN5CDLCJU";

/** `keypair` pays 1 XLM to `to`, twice under one key. Returns both answers. */
export async function payTwice({ rpc, keypair, to, file, say }) {
  // The store remembers every payment, also after a crash. Keep the file.
  const store = new SqliteStore(file);
  try {
    const payonce = createPayOnce({
      rpc,
      networkPassphrase,
      store,
      signer: { publicKey: keypair.publicKey(), sign: (tx) => (tx.sign(keypair), tx) }, // the key stays in your app
      mode: "receipt", // the contract keeps a receipt for each payment, and refuses a second one
      receiptContract,
    });
    await payonce.resume(); // at startup: finish whatever a crash left open

    // The key is your own name for this payment, such as an invoice number.
    const payment = { key: `demo:${Date.now()}`, to, asset: "native", amount: "1" };

    const first = await payonce.pay(payment);
    if (first.state !== "CONFIRMED") throw new Error(`the payment is ${first.state}: ${first.reason}`);
    say(`3. Pay 1 XLM: ${first.state}\n   https://stellar.expert/explorer/testnet/tx/${first.evidence.txHash}`);

    const second = await payonce.pay(payment); // the same key: PayOnce gives the stored answer
    if (second.evidence?.txHash !== first.evidence.txHash) throw new Error("the second answer is another transaction");
    say("4. Same payment again: already paid. Nothing sent.");
    return { first, second };
  } finally {
    store.close();
  }
}

/** Two ledgers later, every server of the network knows what happened until now. */
export async function twoLedgersLater(read, pauseMs) {
  const target = (await patiently(read.now, pauseMs)) + 2;
  while ((await patiently(read.seen, pauseMs)) < target) await new Promise((r) => setTimeout(r, pauseMs));
}

/** Horizon is Stellar's public history. Count there, not in PayOnce. */
export async function paymentsOnHorizon({ rpc, horizonUrl, payer, to, pauseMs }) {
  await twoLedgersLater({ now: () => rpc.latestLedger(), seen: async () => (await getJson(horizonUrl)).history_latest_ledger }, pauseMs);
  const landed = (await readOperations(horizonUrl, payer)).filter((o) => o.transaction_successful);
  return landed.flatMap((o) => transfersOf(o, payer)).filter((t) => t.recipient === to).length;
}

/** The whole example. The tests give it a pretend ledger. */
export async function example({ rpc, horizonUrl, friendbotUrl, file, pauseMs = 1000, say }) {
  const ledger = () => rpc.latestLedger();
  const [keypair, recipient] = await Promise.all([friendbotAccount(friendbotUrl), friendbotAccount(friendbotUrl)]);
  const [payer, to] = [keypair.publicKey(), recipient.publicKey()];
  await twoLedgersLater({ now: ledger, seen: ledger }, pauseMs);
  say(`1. New payer:     ${payer}`);
  say(`2. New recipient: ${to}`);

  await payTwice({ rpc, keypair, to, file, say });

  const payments = await paymentsOnHorizon({ rpc, horizonUrl, payer, to, pauseMs });
  say(`5. Horizon: ${payments} payment${payments === 1 ? "" : "s"} to the recipient`);
  return payments;
}

if (import.meta.main) {
  setDefaultAutoSelectFamilyAttemptTimeout(5000); // Node gives up on an address after 0.25 s, too soon for a slow connection
  console.log("\nPayOnce on Stellar testnet: one payment, asked for twice\n");
  try {
    const payments = await example({
      rpc: new RpcClient({ rpcUrl: "https://soroban-testnet.stellar.org", networkPassphrase, receiptContract }),
      horizonUrl: "https://horizon-testnet.stellar.org",
      file: "pay-twice.sqlite", // git ignores it
      say: (line) => console.log(`${line}\n`),
    });
    if (payments !== 1) process.exitCode = 1;
  } catch (e) {
    console.error(`Stopped: ${e.message}`);
    process.exitCode = 1;
  }
}
