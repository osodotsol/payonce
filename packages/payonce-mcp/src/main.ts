#!/usr/bin/env node
// Starts the server on standard input and output, for one run of one agent. Settings come from the environment only.
// Standard output belongs to the protocol; everything for the operator goes to standard error.

import { Networks, rpc } from "@stellar/stellar-sdk";
import { serveStdio } from "@modelcontextprotocol/server/stdio";
import { RpcClient, SqliteStore, createPayOnce } from "payonce";
import { payOnceMcp, withoutSecrets } from "./server.js";
import { Stop, settings, stop } from "./settings.js";

const HELP = `payonce-mcp: PayOnce's tools for an AI agent, over MCP on standard input and output. Testnet only.

  PAYONCE_SECRET            the payer's secret key. Required; read from here only, never logged or returned
  PAYONCE_RUN_ID            ID of the agent's run. Required; keep it when you restart the server for the same run
  PAYONCE_SPEND_CAP         the most this run may spend, as JSON: {"native":"5"}. Required
  PAYONCE_APPROVAL          "ask" (default): a person at the client approves each new payment
                            "within-cap": every payment within the cap is approved
  PAYONCE_STORE             the SQLite file (payonce-mcp.sqlite)
  PAYONCE_RECEIPT_CONTRACT  C...: use receipt mode
  PAYONCE_NETWORK           "testnet", the only one that is accepted
  PAYONCE_RPC_URL, PAYONCE_HORIZON_URL  other testnet servers`;

const log = (line: string) => console.error(`payonce-mcp: ${withoutSecrets(line)}`);

async function main() {
  if (process.argv.includes("--help")) return console.error(HELP);
  if (process.argv.length > 2) stop("there are no arguments; a secret key belongs in PAYONCE_SECRET only (see --help)");
  const { keypair, runId, cap, approval, receiptContract, storePath, rpcUrl, horizonUrl } = settings(process.env);
  const server = new rpc.Server(rpcUrl, { allowHttp: rpcUrl.startsWith("http://"), timeout: 30_000 });
  // The server decides which network a transaction reaches, so ask it before anything is signed.
  if ((await server.getNetwork()).passphrase !== Networks.TESTNET) stop("the RPC server is not on testnet");

  const networkPassphrase = Networks.TESTNET;
  const store = new SqliteStore(storePath);
  const payonce = createPayOnce({
    rpc: new RpcClient({ rpcUrl, networkPassphrase, receiptContract, server }), networkPassphrase, store,
    signer: { publicKey: keypair.publicKey(), sign: (tx) => (tx.sign(keypair), tx) }, mode: receiptContract ? "receipt" : "classic", receiptContract,
  });
  const create = payOnceMcp({ payonce, store, runId, spendCapPerRun: cap, ...(approval === "within-cap" && { approve: () => true }), horizonUrl, log });
  serveStdio(create, { onerror: (e) => log(e.name) });
  // The client is gone. Whatever was being paid is in the store, and the next start goes on with it.
  process.stdin.once("end", () => process.exit(0));
  log(`ready on testnet, payer ${keypair.publicKey()}, approval: ${approval}`);
  payonce.resume().then(
    (items) => items.length && log(`went on with ${items.length} open payment(s) from before`),
    (e: unknown) => log(`could not go on with open payments: ${e instanceof Error ? e.name : "unknown error"}`),
  );
}

main().catch((e: unknown) => {
  // Texts of other errors could hold anything, so only their kind is shown.
  log(e instanceof Stop ? e.message : `could not start: ${e instanceof Error ? e.name : "unknown error"}`);
  process.exit(e instanceof Stop ? 2 : 1);
});
