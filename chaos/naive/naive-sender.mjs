// DELIBERATELY NAIVE EXAMPLE, not any named project's code. It exists to be compared with PayOnce, and
// it can pay twice. Do not copy it.
//
// Its one mistake: it believes the reply. The exact policy:
// 1. Read the payer's current sequence number, build a NEW transaction, sign it and send it.
// 2. No reply (timeout or 5xx), TRY_AGAIN_LATER or ERROR: take it as "not sent", wait a moment and go
//    back to 1. At most 3 tries.
// 3. PENDING or DUPLICATE: take it as "sent" and look the transaction up until it lands or expires.
//    Nothing is rebuilt after that.
// Everything else is done with ordinary care: reads are repeated until they work, every transaction
// has an expiry, and a payment that is known to have landed is marked done and never sent again.

import { Account, Asset, Operation, TransactionBuilder } from "@stellar/stellar-sdk";

export const LABEL = "deliberately naive example, not any named project's code";
export const MAX_TRIES = 3;

/**
 * @param {object} o
 * @param {{ send: Function, getTx: Function, accountSequence: Function }} o.rpc PayOnce's RpcClient, used
 *   here only as a plain client: it throws on a timeout or a 5xx.
 * @param {{ publicKey: string, sign: Function }} o.signer
 * @param {{ has: (key: string) => boolean, add: (key: string) => void }} o.done Payments known to have landed.
 * @param {number} [o.txSeconds] How long each transaction stays valid.
 * @param {number} [o.retryWaitMs] Pause before sending again.
 */
export function createNaiveSender({ rpc, signer, networkPassphrase, done, txSeconds = 60, retryWaitMs = 3000, pollMs = 1000, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) }) {
  /** Reads are harmless to repeat. */
  async function read(what) {
    for (let left = 60; ; left--) {
      try {
        return await what();
      } catch (e) {
        if (left === 0) throw e;
        await sleep(pollMs);
      }
    }
  }

  async function build({ to, amount }) {
    const sequence = await read(() => rpc.accountSequence(signer.publicKey));
    const tx = new TransactionBuilder(new Account(signer.publicKey, sequence), { fee: "100", networkPassphrase })
      .addOperation(Operation.payment({ destination: to, asset: Asset.native(), amount }))
      .setTimeout(txSeconds)
      .build();
    return signer.sign(tx);
  }

  async function waitFor(hash) {
    for (const end = Date.now() + (txSeconds + 5) * 1000; Date.now() < end; await sleep(pollMs)) {
      const seen = await rpc.getTx(hash).catch(() => null);
      if (seen?.status === "SUCCESS") return "PAID";
      if (seen?.status === "FAILED") return "FAILED";
    }
    return "UNKNOWN";
  }

  return {
    /** @returns {Promise<{ key: string, state: string, tries: number }>} What it believes, which may be wrong. */
    async pay(payment) {
      if (done.has(payment.key)) return { key: payment.key, state: "PAID", tries: 0 };
      for (let tries = 1; tries <= MAX_TRIES; tries++) {
        if (tries > 1) await sleep(retryWaitMs);
        const tx = await build(payment);
        let status;
        try {
          ({ status } = await rpc.send(tx.toXdr()));
        } catch {
          continue; // the mistake: no reply does not mean "not sent"
        }
        if (status !== "PENDING" && status !== "DUPLICATE") continue; // and neither do these
        const state = await waitFor(Buffer.from(tx.hash()).toString("hex"));
        if (state === "PAID") done.add(payment.key);
        return { key: payment.key, state, tries };
      }
      return { key: payment.key, state: "GAVE_UP", tries: MAX_TRIES };
    },
  };
}
