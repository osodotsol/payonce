// The pattern that docs/market-evidence.md documents (Neurowealth/Backend, issue #657): after a confirmation
// timeout the hash is dropped and the payment is submitted again. Our own code, not that project's.
// packages/payonce/test/snippets.test.ts runs it and sees it pay twice. Do not copy it.

import { Asset, BASE_FEE, Networks, Operation, TransactionBuilder } from "@stellar/stellar-sdk";

// #region shown
export async function payWithRetry(server, keypair, payment) {
  const { to, amount } = payment;
  for (let attempt = 1; attempt <= 3; attempt++) {
    const payer = keypair.publicKey();
    const account = await server.getAccount(payer);
    const tx = new TransactionBuilder(account, {
      fee: BASE_FEE,
      networkPassphrase: Networks.TESTNET,
    })
      .addOperation(Operation.payment({
        destination: to,
        asset: Asset.native(),
        amount,
      }))
      .setTimeout(60)
      .build();
    tx.sign(keypair);

    const { hash } = await server.sendTransaction(tx);
    const result = await server.pollTransaction(hash, {
      attempts: 5,
    });
    if (result.status === "SUCCESS") return hash;
    // Not confirmed in time. Drop this hash and try again
    // with a new transaction. The first one can still land.
  }
  throw new Error("payment failed");
}
// #endregion
