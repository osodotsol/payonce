// The payout console: an example of an ordinary app that pays people through PayOnce. Testnet only.
//
//   PAYER_SECRET      the payer's testnet secret key (required)
//   RECEIPT_CONTRACT  use receipt mode with this contract; without it, classic mode
//   PORT              default 4180
//   CONSOLE_DATA      folder for the payment store and the current list; default ./console-data
//   RPC_URL           default https://soroban-testnet.stellar.org
//   HORIZON_URL       default https://horizon-testnet.stellar.org; asked at the end whether anybody was paid twice
//
// The key stays in this process: it is not saved, logged or sent to the browser.

import { mkdirSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Keypair, Networks, StrKey, TransactionBuilder, rpc } from "@stellar/stellar-sdk";
import { RpcClient, SqliteStore, createPayOnce, txHashHex } from "payonce";
import { createActivity } from "./lib/activity.mjs";
import { Busy, createBatch } from "./lib/batch.mjs";
import { paidTwice } from "./lib/count.mjs";
import { readPayouts } from "./lib/csv.mjs";

const MAX_BODY = 1024 * 1024;
const FILES = {
  "/": ["index.html", "text/html; charset=utf-8"],
  "/app.js": ["app.js", "text/javascript; charset=utf-8"],
  "/style.css": ["style.css", "text/css; charset=utf-8"],
  "/icon.svg": ["icon.svg", "image/svg+xml"],
  "/example.csv": ["example.csv", "text/csv; charset=utf-8"],
  // The site's own fonts, with their licences next to them. Without them the page uses the system's.
  "/newsreader.woff2": ["../../site/fonts/newsreader.woff2", "font/woff2"],
  "/public-sans.woff2": ["../../site/fonts/public-sans.woff2", "font/woff2"],
};

function stop(message) {
  console.error(`console: ${message}`);
  process.exit(2);
}

const env = process.env;
const networkPassphrase = Networks.TESTNET;
if (env.NETWORK_PASSPHRASE && env.NETWORK_PASSPHRASE !== networkPassphrase) stop("this example runs on testnet only; NETWORK_PASSPHRASE is another network");
if (!env.PAYER_SECRET) stop("PAYER_SECRET is not set (see apps/console/README.md)");
if (!StrKey.isValidEd25519SecretSeed(env.PAYER_SECRET)) stop("PAYER_SECRET is not a valid Stellar secret key");
if (env.RECEIPT_CONTRACT && !StrKey.isValidContract(env.RECEIPT_CONTRACT)) stop("RECEIPT_CONTRACT is not a contract address (C...)");

const keypair = Keypair.fromSecret(env.PAYER_SECRET);
delete env.PAYER_SECRET;
const payer = keypair.publicKey();
const receiptContract = env.RECEIPT_CONTRACT || undefined;
const mode = receiptContract ? "receipt" : "classic";
const rpcUrl = env.RPC_URL || "https://soroban-testnet.stellar.org";
const dryRun = env.CONSOLE_DRY_RUN === "1";
const port = Number(env.PORT || 4180);
const data = resolve(env.CONSOLE_DATA || "console-data");
mkdirSync(data, { recursive: true });

// The SDK refuses plain http, which only a pretend network on this machine needs.
const local = rpcUrl.startsWith("http://127.0.0.1:");
const server = local ? new rpc.Server(rpcUrl, { allowHttp: true, timeout: 5000 }) : undefined;
/** Asks which network this is. One lost connection is no reason to give up; nothing has been paid yet. */
async function askNetwork(tries = 5) {
  for (let i = 1; ; i++) {
    try {
      return await (server ?? new rpc.Server(rpcUrl, { timeout: 15_000 })).getNetwork();
    } catch (e) {
      if (i === tries) return stop(`the RPC server does not answer: ${e.message}`);
      console.log(`the RPC server does not answer yet (${e.message}); asking again`);
      await new Promise((r) => setTimeout(r, 2000));
    }
  }
}
const { passphrase } = await askNetwork();
if (passphrase !== networkPassphrase) stop("the RPC server is not on testnet");

/** The library's client, which also tells the page what is sent and what the ledger answers. It changes neither. */
class WatchedClient extends RpcClient {
  async send(signedXdr) {
    const hash = txHashHex(TransactionBuilder.fromXdr(signedXdr, networkPassphrase));
    tell("sending", hash);
    try {
      return await super.send(signedXdr);
    } catch (e) {
      tell("noReply", hash);
      throw e;
    }
  }

  async getTx(hash) {
    const answer = await super.getTx(hash);
    tell("seen", hash, answer);
    return answer;
  }
}
/** Only for showing, so an error in it must not reach the payment. */
function tell(what, ...about) {
  try {
    batch.watch[what](...about);
  } catch (e) {
    console.error(`console: activity: ${e.message}`);
  }
}

const payonce = createPayOnce({
  rpc: new WatchedClient({ rpcUrl, networkPassphrase, receiptContract, server }),
  networkPassphrase,
  store: new SqliteStore(join(data, "payments.sqlite")),
  signer: { publicKey: payer, sign: (tx) => (tx.sign(keypair), tx) },
  mode,
  receiptContract,
  namespace: "payout-console",
  // How long a killed process keeps its payments locked, and so how long a restart may wait.
  lockTtlMs: Number(env.LOCK_TTL_MS || 20_000),
  pollMs: Number(env.POLL_MS || 1000),
});
// A pretend network has no public history unless it says where.
const horizonUrl = env.HORIZON_URL || undefined;
const batch = createBatch({
  payonce,
  file: join(data, "batch.json"),
  activity: createActivity({ file: join(data, "activity.json"), dryRun }),
  count: local && !horizonUrl ? undefined : (o) => paidTwice({ payer, horizonUrl, ...o }),
  log: (line) => console.log(line),
});

const about = { payer, mode, receiptContract: receiptContract ?? null, network: dryRun ? "pretend ledger" : "testnet", dryRun };

async function readBody(req) {
  let size = 0;
  const parts = [];
  for await (const part of req) {
    size += part.length;
    if (size > MAX_BODY) return null;
    parts.push(part);
  }
  return Buffer.concat(parts).toString("utf8");
}

async function handle(req, res) {
  const send = (status, body, headers = {}) => res.writeHead(status, { "content-type": "application/json", "cache-control": "no-store", ...headers }).end(typeof body === "string" || Buffer.isBuffer(body) ? body : JSON.stringify(body));
  // Another website open in the same browser must not be able to read this page or start a payment.
  if (![`127.0.0.1:${port}`, `localhost:${port}`].includes(req.headers.host)) return send(403, { error: "open the console at its own address" });
  const { pathname } = new URL(req.url, "http://localhost");

  if (req.method === "GET") {
    if (FILES[pathname]) {
      const [name, type] = FILES[pathname];
      return send(200, readFileSync(fileURLToPath(new URL(`./public/${name}`, import.meta.url))), {
        "content-type": type,
        "content-security-policy": "default-src 'self'; frame-ancestors 'none'",
      });
    }
    if (pathname === "/api/batch") return send(200, { ...about, ...batch.status() });
    if (pathname === "/api/proof") {
      const proof = { writtenAt: new Date().toISOString(), ...about, note: dryRun ? "DRY RUN on a pretend ledger. This proves nothing." : "Look up each hash on Horizon or stellar.expert (testnet).", payments: batch.proof() };
      return send(200, JSON.stringify(proof, null, 2), { "content-disposition": 'attachment; filename="payout-proof.json"' });
    }
  }
  if (req.method === "POST" && ["/api/batch", "/api/pay"].includes(pathname)) {
    // A form on another site cannot set this header.
    if (req.headers["x-payout-console"] !== "1") return send(403, { error: "missing header" });
    try {
      if (pathname === "/api/pay") {
        batch.press();
        return send(202, {});
      }
      const text = await readBody(req);
      if (text === null) return send(413, { problems: ["the file is larger than 1 MB"] });
      const { rows, problems, notes } = readPayouts(text, { payer, mode, receiptContract });
      if (problems.length) return send(400, { problems });
      batch.set(rows);
      return send(200, { notes });
    } catch (e) {
      if (e instanceof Busy) return send(409, { problems: [e.message] });
      throw e;
    }
  }
  return send(404, { error: "not found" });
}

createServer((req, res) => {
  handle(req, res).catch((e) => {
    console.error(`console: ${e.message}`);
    if (!res.headersSent) res.writeHead(500, { "content-type": "application/json" });
    res.end(JSON.stringify({ problems: ["something went wrong; see the console's own window"] }));
  });
}).once("error", (e) => stop(e.code === "EADDRINUSE" ? `port ${port} is in use; set PORT to another one` : e.message)).listen(port, "127.0.0.1", () => {
  console.log(`payout console: http://127.0.0.1:${port}  (${dryRun ? "DRY RUN, pretend ledger" : "testnet"}, ${mode} mode)`);
  console.log(`payer: ${payer}`);
  batch.resume();
});
