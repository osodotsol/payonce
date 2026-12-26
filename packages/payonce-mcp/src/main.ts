#!/usr/bin/env node
// Starts the server on standard input and output, for one run of one agent. Settings come from the environment only.
// Standard output belongs to the protocol; everything for the operator goes to standard error.

import { Keypair, Networks, StrKey, rpc } from "@stellar/stellar-sdk";
import { serveStdio } from "@modelcontextprotocol/server/stdio";
import { RpcClient, SqliteStore, createPayOnce } from "payonce";
import { payOnceMcp, withoutSecrets } from "./server.js";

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

function settings(env: NodeJS.ProcessEnv) {
  const text = (name: string) => env[name]?.trim() || undefined;
  const need = (name: string) => text(name) ?? stop(`set ${name} (see --help)`);
  const network = text("PAYONCE_NETWORK") ?? "testnet";
  if (network !== "testnet") stop("only testnet is accepted: this server refuses mainnet");
  const secret = need("PAYONCE_SECRET");
  if (!StrKey.isValidEd25519SecretSeed(secret)) stop("PAYONCE_SECRET is not a valid Stellar secret key");
  delete env.PAYONCE_SECRET; // nothing this process starts or prints can inherit it
  let cap: unknown;
  try {
    cap = JSON.parse(need("PAYONCE_SPEND_CAP"));
  } catch {
    stop('PAYONCE_SPEND_CAP must be JSON such as {"native":"5"}');
  }
  if (typeof cap !== "object" || cap === null || Array.isArray(cap) || Object.values(cap).some((v) => typeof v !== "string")) stop('PAYONCE_SPEND_CAP must be JSON such as {"native":"5"}, with the amounts as text');
  const approval = text("PAYONCE_APPROVAL") ?? "ask";
  if (approval !== "ask" && approval !== "within-cap") stop('PAYONCE_APPROVAL must be "ask" or "within-cap"');
  const receiptContract = text("PAYONCE_RECEIPT_CONTRACT");
  if (receiptContract && !StrKey.isValidContract(receiptContract)) stop("PAYONCE_RECEIPT_CONTRACT must be a contract address (C...)");
  const url = (name: string, standard: string) => {
    const value = text(name) ?? standard;
    const local = /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?(\/|$)/.test(value);
    if (!URL.canParse(value) || !(value.startsWith("https://") || local) || new URL(value).username) stop(`${name} must be an https:// address (http:// only for this machine)`);
    return value.replace(/\/+$/, "");
  };
  return {
    keypair: Keypair.fromSecret(secret), runId: need("PAYONCE_RUN_ID"), cap: cap as Record<string, string>, approval, receiptContract,
    storePath: text("PAYONCE_STORE") ?? "payonce-mcp.sqlite",
    rpcUrl: url("PAYONCE_RPC_URL", "https://soroban-testnet.stellar.org"), horizonUrl: url("PAYONCE_HORIZON_URL", "https://horizon-testnet.stellar.org"),
  };
}

class Stop extends Error {}
function stop(why: string): never {
  throw new Stop(why);
}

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
