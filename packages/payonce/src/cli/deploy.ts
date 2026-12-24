// Puts the bundled receipt contract on testnet. Safe to repeat: the contract's address follows from
// the deployer and the wasm, so a second run finds the first one's contract instead of making another.

import { createHash } from "node:crypto";
import { Account, Address, Contract, Keypair, Networks, Operation, StrKey, TimeoutInfinite, TransactionBuilder, hash, xdr, type rpc } from "@stellar/stellar-sdk";
import { RpcClient } from "../client.js";
import { resultCode, txHashHex } from "../stellar.js";
import { DEFAULT_LEDGER_WINDOW } from "../tx.js";

export type DeployServer = Pick<rpc.Server, "getLatestLedger" | "getLedgerEntries" | "getTransaction" | "prepareTransaction" | "sendTransaction" | "simulateTransaction">;

export interface Deployment {
  contractId: string;
  wasmHash: string;
  /** Transactions this run made. Empty when the contract was already there. */
  transactions: { step: "upload" | "create"; hash: string }[];
}

/** Lookups in a row without an answer before giving up. */
const MAX_UNANSWERED = 30;

export function contractIdFor(deployer: string, salt: Uint8Array): string {
  const preimage = xdr.HashIdPreimage.envelopeTypeContractId(
    new xdr.HashIdPreimageContractId({
      networkId: hash(new TextEncoder().encode(Networks.TESTNET)),
      contractIdPreimage: xdr.ContractIdPreimage.contractIdPreimageFromAddress(
        new xdr.ContractIdPreimageFromAddress({ address: new Address(deployer).toScAddress(), salt }),
      ),
    }),
  );
  return StrKey.encodeContract(hash(preimage.toXdr()));
}

export async function deployReceipt(
  server: DeployServer,
  signer: Keypair,
  wasm: Uint8Array,
  pause: () => Promise<void> = () => new Promise((r) => setTimeout(r, 1000)),
): Promise<Deployment> {
  const wasmHash = new Uint8Array(createHash("sha256").update(wasm).digest());
  const deployer = signer.publicKey();
  const contractId = contractIdFor(deployer, wasmHash);
  const transactions: Deployment["transactions"] = [];
  const exists = async (key: xdr.LedgerKey) => (await server.getLedgerEntries(key)).entries.length > 0;

  if (!(await exists(new Contract(contractId).getFootprint()))) {
    const code = xdr.LedgerKey.contractCode(new xdr.LedgerKeyContractCode({ hash: new xdr.Hash(wasmHash) }));
    if (!(await exists(code))) {
      transactions.push({ step: "upload", hash: await land(server, signer, Operation.uploadContractWasm({ wasm }), pause) });
    }
    const create = Operation.createCustomContract({ address: new Address(deployer), wasmHash, salt: wasmHash });
    transactions.push({ step: "create", hash: await land(server, signer, create, pause) });
  }
  return { contractId, wasmHash: Buffer.from(wasmHash).toString("hex"), transactions };
}

/** Send one transaction and wait for the ledger's verdict, resending the same bytes (R3, R5). */
async function land(server: DeployServer, signer: Keypair, operation: xdr.Operation, pause: () => Promise<void>): Promise<string> {
  // Not server.getAccount(), which calls every outage "Account not found" (F-15).
  const client = new RpcClient({ rpcUrl: "", networkPassphrase: Networks.TESTNET, server });
  const account = new Account(signer.publicKey(), await client.accountSequence(signer.publicKey()));
  const maxLedger = (await server.getLatestLedger()).sequence + DEFAULT_LEDGER_WINDOW;
  const tx = await server.prepareTransaction(
    new TransactionBuilder(account, { fee: "100", networkPassphrase: Networks.TESTNET })
      .addOperation(operation)
      .setLedgerbounds(0, maxLedger)
      .setTimeout(TimeoutInfinite)
      .build(),
  );
  tx.sign(signer);
  const txHash = txHashHex(tx);
  for (let unanswered = 0; unanswered < MAX_UNANSWERED; ) {
    // A lost reply proves nothing, so only the lookup below can end the wait.
    await server.sendTransaction(tx).catch(() => undefined);
    await pause();
    const seen = await server.getTransaction(txHash).catch(() => undefined);
    unanswered = seen ? 0 : unanswered + 1;
    if (seen?.status === "SUCCESS") return txHash;
    if (seen?.status === "FAILED") throw new Error(`transaction ${txHash} failed: ${resultCode(seen.resultXdr)}`);
    if (seen && seen.latestLedger > maxLedger) throw new Error(`transaction ${txHash} did not land in time; it is safe to run this again`);
  }
  throw new Error(`the RPC server stopped answering while transaction ${txHash} was open; it is safe to run this again`);
}
