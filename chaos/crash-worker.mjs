// One server of an app that uses PayOnce, as a process of its own: a SQLite store in a file and the
// real RpcClient. It can kill itself, with no cleanup, at a named point (chaos/points.mjs).
//
// Started by chaos/run-worker.mjs with its configuration as the only argument. The secret key comes
// from PAYER_SECRET and is never written. Testnet only: the passphrase is fixed here.

import { appendFileSync } from "node:fs";
import { Keypair, Networks, rpc } from "@stellar/stellar-sdk";
import { instrument, overlay } from "./points.mjs";

const config = JSON.parse(process.argv[2]);
const { action, payment, mode, receiptContract, crashAt, holdAt, sequenceOffset = 0 } = config;

// Straight to a file, so that everything up to the moment of death survives it.
const emit = (event, detail = {}) =>
  appendFileSync(config.events, `${JSON.stringify({ event, at: new Date().toISOString(), ...detail })}\n`);

/** Die like a power cut: no exit handlers, no closing of the database. */
function die(point, detail) {
  emit("dying", { point, ...detail });
  process.kill(process.pid, "SIGKILL");
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0); // nothing may run after it
}

/** Tell the parent this worker is ready, and wait for its go. */
let released = false;
async function hold(point) {
  if (released) return;
  const go = new Promise((r) => process.once("message", r));
  emit("holding", { point });
  process.send("ready");
  await go;
  released = true;
  emit("released", { point });
}

function reach(point, detail) {
  if (point === crashAt) die(point, detail);
  if (point === holdAt) return hold(point);
}

async function run() {
  const lib = await import(config.library);
  const keypair = Keypair.fromSecret(process.env.PAYER_SECRET.trim());
  const server = new rpc.Server(config.rpcUrl, { timeout: config.timeoutMs, allowHttp: config.rpcUrl.startsWith("http://127.0.0.1:") });
  recordCalls(server);
  const file = new lib.SqliteStore(config.dbFile);
  const client = new lib.RpcClient({ rpcUrl: config.rpcUrl, networkPassphrase: Networks.TESTNET, receiptContract, server });
  const { store, rpc: wrapped } = instrument({ store: file, rpc: client, reach });
  const engine = lib.createPayOnce({
    // An offset stands for a server that has already counted the other server's transaction.
    rpc: overlay(wrapped, {
      accountSequence: async (account) => (BigInt(await client.accountSequence(account)) + BigInt(sequenceOffset)).toString(),
    }),
    store,
    networkPassphrase: Networks.TESTNET,
    signer: { publicKey: keypair.publicKey(), sign: (tx) => (tx.sign(keypair), tx) },
    mode,
    receiptContract,
    ...config.engine,
  });

  const attempts = () => {
    const evidence = engine.status(payment.key)?.evidence;
    const key = evidence?.intentKey ?? file.listOpen()[0]?.key;
    return key ? file.attemptsOf(key).map(({ n, txHash, builtAtLedger, maxLedger, result }) => ({ n, txHash, builtAtLedger, maxLedger, result })) : [];
  };
  const plain = (r) => r && { ...r, evidence: r.evidence && { ...r.evidence, intentKey: Buffer.from(r.evidence.intentKey).toString("hex") } };

  if (holdAt === "start") await hold("start");
  if (action === "recover") {
    // What an app does after a restart: resume(), then its own retry of the same payment.
    emit("found", { state: engine.status(payment.key)?.state ?? null, attempts: attempts() });
    const items = await engine.resume();
    emit("resumed", { items: items.map((i) => ({ key: i.key, state: i.result?.state, error: i.error && String(i.error) })) });
  }
  const result = await engine.pay(payment);
  emit("result", { ...plain(result), attempts: attempts() });
  file.close();
}

/** Every JSON-RPC exchange, as it was on the wire. Requests hold only public data. */
function recordCalls(server) {
  const note = (request, outcome) => {
    const { method, params } = typeof request?.data === "string" ? JSON.parse(request.data) : (request?.data ?? {});
    emit("rpc", { method, params, ...outcome });
  };
  server.httpClient.interceptors.response.use(
    (r) => (note(r.config, { response: r.data }), r),
    (e) => (note(e.config, { failure: e.message, status: e.response?.status }), Promise.reject(e)),
  );
}

try {
  await run();
} catch (e) {
  emit("error", { message: e instanceof Error ? `${e.name}: ${e.message}` : String(e) });
  process.exitCode = 1;
} finally {
  if (process.connected) process.disconnect();
}
