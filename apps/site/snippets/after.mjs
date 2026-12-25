// The same payment through PayOnce's public API. packages/payonce/test/snippets.test.ts runs this file under
// the same late confirmation, asks for the payment again after a restart, and sees one payment.

// #region shown
import { createPayOnce } from "payonce";

// Once, when your app starts.
//   rpc:   new RpcClient({ rpcUrl, networkPassphrase })
//   store: new SqliteStore("payments.sqlite")
export async function connect(app) {
  const { rpc, store, networkPassphrase, keypair } = app;
  const payonce = createPayOnce({
    rpc,
    store,
    networkPassphrase,
    signer: {
      publicKey: keypair.publicKey(),
      sign: (tx) => (tx.sign(keypair), tx),
    },
    mode: "classic",
  });
  // Finish whatever a crash left open.
  await payonce.resume();
  return payonce;
}

// For each payment, as often as you like.
// The key is your own ID for it.
export async function payPerson(payonce, payment) {
  const { key, to, amount } = payment;
  return payonce.pay({ key, to, asset: "native", amount });
}
// #endregion
