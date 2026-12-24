// One sending server of the chaos run, as a process of its own. Each payer works through its own queue,
// and all queues run at the same time. The parent (chaos/run.mjs) may kill this process at any moment.
//
// The whole job, secret keys included, arrives as one message from the parent, so that no key is ever
// on a command line, in the environment or on disk. Testnet only: the passphrase is fixed here.

import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { Keypair, Networks, rpc } from "@stellar/stellar-sdk";
import { createNaiveSender } from "./naive/naive-sender.mjs";

process.on("disconnect", () => process.exit(1)); // never outlive the run

const next = () => new Promise((r) => process.once("message", r));
const job = await next();
const { sender, receiptContract, timing } = job;
const lib = await import(job.library);

const store = sender === "naive" ? progressFile(job.store) : new lib.SqliteStore(job.store);
process.send({ type: "ready" });
await next(); // so that two workers start together

try {
  await Promise.all(job.queues.map(sender === "naive" ? runNaive : runPayOnce));
  end({ type: "done" });
} catch (e) {
  end({ type: "error", message: e instanceof Error ? `${e.name}: ${e.message}` : String(e) });
}

/** Leave once the parent has the last message. It must not hang up first: Node then never reports "close". */
function end(message) {
  process.send(message, () => process.exit(message.type === "done" ? 0 : 1));
}

/** The naive sender's memory: the keys it saw land, one per line. */
function progressFile(path) {
  const read = () => (existsSync(path) ? readFileSync(path, "utf8").split("\n") : []);
  return { has: (key) => read().includes(key), add: (key) => appendFileSync(path, `${key}\n`) };
}

function connect({ secret, rpcUrl }) {
  const keypair = Keypair.fromSecret(secret);
  const server = new rpc.Server(rpcUrl, { timeout: timing.timeoutMs, allowHttp: rpcUrl.startsWith("http://127.0.0.1:") });
  return {
    client: new lib.RpcClient({ rpcUrl, networkPassphrase: Networks.TESTNET, receiptContract, server }),
    signer: { publicKey: keypair.publicKey(), sign: (tx) => (tx.sign(keypair), tx) },
  };
}

async function runNaive(queue) {
  const { client, signer } = connect(queue);
  const naive = createNaiveSender({ rpc: client, signer, networkPassphrase: Networks.TESTNET, done: store, ...timing });
  for (const payment of queue.payments) {
    const { state } = await naive.pay(payment);
    process.send({ type: "item", key: payment.key, state });
  }
}

/** What an app does: resume() after a restart, then its list; and resume() again for what stays open. */
async function runPayOnce(queue) {
  const { client, signer } = connect(queue);
  const engine = lib.createPayOnce({
    rpc: client, networkPassphrase: Networks.TESTNET, store, signer, mode: sender, receiptContract,
    pollMs: timing.pollMs, lockTtlMs: timing.lockTtlMs, ...(job.ledgerWindow && { ledgerWindow: job.ledgerWindow }),
  });
  if (job.restarted) await engine.resume();
  for (const payment of queue.payments) {
    let result;
    let error;
    for (let round = 0; round < 10; round++) {
      error = undefined;
      try {
        result = await engine.pay(payment);
      } catch (e) {
        if (!(e instanceof lib.RpcUnavailable || e instanceof lib.StoreBusy)) throw e;
        error = e.message;
      }
      if (!error && lib.isFinal(result.state)) break;
      await engine.resume();
    }
    const status = engine.status(payment.key);
    process.send({ type: "item", key: payment.key, state: status?.state ?? "NOT_SAVED", reason: status?.reason ?? null, error });
  }
}
