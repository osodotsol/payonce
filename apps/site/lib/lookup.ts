// Live lookups, made by the visitor's browser straight at Stellar's public testnet servers. They read; they
// never sign or send. The addresses are fixed, so a lookup can only ever ask testnet.

export const HORIZON = "https://horizon-testnet.stellar.org";
export const RPC = "https://soroban-testnet.stellar.org";
export const TESTNET = "Test SDF Network ; September 2015";

export class LookupProblem extends Error {}

type Fetch = typeof fetch;
const ask = async (get: Fetch, url: string, init?: RequestInit) => {
  try {
    return await get(url, { ...init, signal: AbortSignal.timeout(15_000) });
  } catch {
    throw new LookupProblem("Testnet's server did not answer. Try again.");
  }
};

export interface FoundTx { hash: string; successful: boolean; ledger: number; at: string; payer: string; feeStroops: number }

/** What testnet knows about a transaction now, or null if it does not know it. */
export async function lookUpTx(text: string, get: Fetch = fetch): Promise<FoundTx | null> {
  const hash = text.trim().toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(hash)) throw new LookupProblem("A transaction hash has 64 characters, 0 to 9 and a to f.");
  const res = await ask(get, `${HORIZON}/transactions/${hash}`);
  if (res.status === 404) return null;
  if (!res.ok) throw new LookupProblem(`Testnet's server answered with status ${res.status}. Try again in a moment.`);
  const t = (await res.json()) as { successful: boolean; ledger: number; created_at: string; source_account: string; fee_charged: string };
  return { hash, successful: t.successful, ledger: t.ledger, at: t.created_at, payer: t.source_account, feeStroops: Number(t.fee_charged) };
}

/** The 32 bytes that stand for a payment ID on the ledger, as PayOnce makes them. */
export async function ledgerKey(paymentId: string, namespace: string): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${TESTNET}|${namespace}\0${paymentId}`)));
}

export interface FoundReceipt { to: string; amount: string; token: string; ledger: number }

/** The receipt the contract holds for a payment ID, or null. It is asked through a simulation, which sends nothing. */
export async function lookUpReceipt(q: { paymentId: string; payer: string; contract: string; namespace: string }, get: Fetch = fetch): Promise<FoundReceipt | null> {
  // Large, so it is only loaded when somebody asks.
  const { Account, Contract, StrKey, TransactionBuilder, nativeToScVal, scValToNative, xdr } = await import("@stellar/stellar-sdk");
  if (!q.paymentId) throw new LookupProblem("Type the payment ID.");
  if (!StrKey.isValidEd25519PublicKey(q.payer)) throw new LookupProblem("The payer must be an account address (G...).");
  if (!StrKey.isValidContract(q.contract)) throw new LookupProblem("The receipt contract must be a contract address (C...).");
  const tx = new TransactionBuilder(new Account(q.payer, "0"), { fee: "100", networkPassphrase: TESTNET })
    .addOperation(new Contract(q.contract).call("receipt", nativeToScVal(q.payer, { type: "address" }), xdr.ScVal.scvBytes(await ledgerKey(q.paymentId, q.namespace))))
    .setTimeout(0)
    .build();
  const res = await ask(get, RPC, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "simulateTransaction", params: { transaction: tx.toXdr() } }) });
  const { result } = (await res.json().catch(() => ({}))) as { result?: { error?: string; results?: { xdr: string }[] } };
  if (!res.ok || !result) throw new LookupProblem("Testnet's server did not give an answer that can be read. Try again.");
  const value = result.results?.[0]?.xdr;
  if (result.error || !value) throw new LookupProblem("The contract did not answer. Is this the address of a PayOnce receipt contract on testnet?");
  const found = scValToNative(xdr.ScVal.fromXdr(value, "base64")) as { to: string; amount: bigint; token?: string; ledger: number } | null;
  if (!found) return null;
  const digits = found.amount.toString().padStart(8, "0");
  return { to: found.to, amount: `${digits.slice(0, -7)}.${digits.slice(-7)}`.replace(/\.?0+$/, ""), token: found.token ?? "", ledger: found.ledger };
}

export interface Tries { first?: true; refused?: true; to?: string; amount?: string }

/** Reads a payment that was sent twice: the try that arrived, the one that was refused, and the contract's receipt. `onSeen` gets each
    part as its answer comes. It ends well only if all of them are there and fit together. */
export async function readTries(q: { paymentId: string; payer: string; contract: string; namespace: string; to: string; amount: string; hash: string; refused: { hash: string } }, onSeen: (part: Tries) => void, get: Fetch = fetch): Promise<void> {
  const no = () => new LookupProblem("Testnet's answer does not fit this payment.");
  const [tx, , receipt] = await Promise.all([
    lookUpTx(q.hash, get).then((t) => { if (!t?.successful || t.payer !== q.payer) throw no(); onSeen({ first: true }); return t; }),
    // A transaction that failed moves no money.
    lookUpTx(q.refused.hash, get).then((t) => { if (!t || t.successful || t.payer !== q.payer) throw no(); onSeen({ refused: true }); }),
    lookUpReceipt(q, get).then((r) => { if (r?.to !== q.to || r.amount !== q.amount) throw no(); onSeen({ to: r.to, amount: r.amount }); return r; }),
  ]);
  if (receipt.ledger !== tx.ledger) throw no();
}

/** What testnet says about one recorded receipt now. Null if it no longer holds the receipt or the transaction. */
export async function readReceipt(q: { paymentId: string; payer: string; contract: string; namespace: string; to: string; amount: string; hash: string }, get: Fetch = fetch): Promise<{ ledger: number; paidOnce: boolean } | null> {
  const [receipt, tx] = await Promise.all([lookUpReceipt(q, get), lookUpTx(q.hash, get)]);
  if (!receipt || !tx) return null;
  // The receipt has to be the one this transaction left: same ledger, person and amount.
  return { ledger: receipt.ledger, paidOnce: tx.successful && tx.ledger === receipt.ledger && tx.payer === q.payer && receipt.to === q.to && receipt.amount === q.amount };
}
