// Throwaway testnet accounts for a chaos run. Their keys exist only in this process's memory.

import { Account, Keypair, Networks, Operation, TimeoutInfinite, TransactionBuilder } from "@stellar/stellar-sdk";

export const FRIENDBOT_URL = "https://friendbot.stellar.org";
const MAX_OPERATIONS = 100;
const MAX_UNANSWERED = 20;

/** Repeat a harmless read until it works, 20 more times at most. */
export async function patiently(read, pauseMs) {
  for (let left = 20; ; left--) {
    try {
      return await read();
    } catch (e) {
      if (left === 0) throw e;
      await new Promise((r) => setTimeout(r, pauseMs));
    }
  }
}

/** A new account with testnet money from Friendbot. */
export async function friendbotAccount(friendbotUrl = FRIENDBOT_URL, tries = 5) {
  const keypair = Keypair.random();
  for (let attempt = 1; ; attempt++) {
    const res = await fetch(`${friendbotUrl}/?addr=${keypair.publicKey()}`, { signal: AbortSignal.timeout(60_000) }).catch((e) => e);
    if (res.ok) return keypair;
    if (attempt === tries) throw new Error(`Friendbot did not fund an account (${res.status ?? res.message})`);
    await new Promise((r) => setTimeout(r, 3000 * attempt));
  }
}

/**
 * Create accounts, at most 100 per transaction. Safe to repeat at every step: an account can only be
 * created once, so a second transaction for the same ones can only fail.
 * @returns {Promise<string[]>} The transaction hashes.
 */
export async function createAccounts({ client, funder, pollMs = 1000, ledgerWindow = 12 }, accounts) {
  const sleep = () => new Promise((r) => setTimeout(r, pollMs));
  const read = (what) => patiently(what, pollMs);
  const hashes = [];
  for (let i = 0; i < accounts.length; i += MAX_OPERATIONS) {
    hashes.push(await createSome(accounts.slice(i, i + MAX_OPERATIONS)));
  }
  // Other RPC nodes may be a moment behind, and to those the accounts do not exist yet.
  const last = await read(() => client.latestLedger());
  while ((await read(() => client.latestLedger())) < last + 2) await sleep();
  return hashes;

  async function createSome(some) {
    for (let round = 0; round < 5; round++) {
      const sequence = await read(() => client.accountSequence(funder.publicKey()));
      const maxLedger = (await read(() => client.latestLedger())) + ledgerWindow;
      const builder = new TransactionBuilder(new Account(funder.publicKey(), sequence), { fee: "200", networkPassphrase: Networks.TESTNET });
      for (const a of some) builder.addOperation(Operation.createAccount({ destination: a.address, startingBalance: a.amount }));
      const tx = builder.setLedgerbounds(0, maxLedger).setTimeout(TimeoutInfinite).build();
      tx.sign(funder);
      const hash = Buffer.from(tx.hash()).toString("hex");
      for (let unanswered = 0; ; ) {
        await client.send(tx.toXdr()).catch(() => undefined);
        await sleep();
        const seen = await client.getTx(hash).catch(() => undefined);
        unanswered = seen ? 0 : unanswered + 1;
        if (unanswered > MAX_UNANSWERED) throw new Error(`creating accounts: the RPC server stopped answering (${hash})`);
        if (seen?.status === "SUCCESS") return hash;
        if (seen?.status === "FAILED") throw new Error(`creating accounts failed: ${seen.resultCode} (${hash})`);
        if (seen && seen.latestLedger > maxLedger + 1) break; // expired: build it again
      }
    }
    throw new Error("creating accounts: no transaction landed; the network may be congested");
  }
}
