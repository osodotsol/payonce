// One live run on testnet: the same five recipients are paid by the deliberately naive sender and by PayOnce,
// each through a fault proxy that loses replies. Then the payments are counted on Horizon.
//
// The store lives only as long as the request, so this run cannot show a crash and a restart. Receipt mode
// makes the ledger the guard. Only payments after the run began are counted, and the amount carries the number
// of the run, so that a payment of an earlier run that lands late is not counted either.

import { createHmac } from "node:crypto";
import { Keypair, rpc } from "@stellar/stellar-sdk";
import { MemoryStore, RpcClient, createPayOnce, type Payment, type StellarClient, type TxSource } from "payonce";
import { createAccounts } from "../../../../chaos/accounts.mjs";
import { auditOperations, getJson, readOperations } from "../../../../chaos/audit/audit.mjs";
import { createNaiveSender } from "../../../../chaos/naive/naive-sender.mjs";
import { startProxy } from "../../../../chaos/proxy/proxy.mjs";
import { BASE_STROOPS, NetworkRefused, RECIPIENTS, TESTNET, type LabConfig } from "./config";

export type LabSender = "naive" | "payonce";
export const LOST_REPLIES = 50; // percent of the answers to sendTransaction
const NAMESPACE = "payonce-lab";

export interface Counted { expected: number; paidOnce: number; paidMoreThanOnce: number; extraPayments: number; missing: number }
export type LabEvent =
  | { type: "start"; runId: string; seed: string; startedAt: string; amount: string; recipients: string[]; payers: Record<LabSender, string>; receiptContract: string; lostReplies: number }
  | { type: "state"; sender: LabSender; index: number; state: string; txHash: string | null }
  | { type: "send"; sender: LabSender; index: number | null; txHash: string | null; replyLost: boolean }
  | { type: "note"; text: string }
  | { type: "count"; ledger: number; source: string; outOfTime: boolean; senders: Record<LabSender, Counted>; recipients: { recipient: string; naive: string[]; payonce: string[] }[]; failed: { sender: LabSender; hash: string }[] }
  | { type: "end" }
  | { type: "stopped"; message: string };

export interface Endpoints { rpcUrl: string; horizonUrl: string }
export const PUBLIC_TESTNET: Endpoints = { rpcUrl: "https://soroban-testnet.stellar.org", horizonUrl: "https://horizon-testnet.stellar.org" };

/** How long things take on the real network. Tests use a faster one. */
export interface Timing { pollMs: number; timeoutMs: number; retryWaitMs: number; txSeconds: number; watchMs: number; sendingMs: number; horizonMs: number }
export const TIMING: Timing = { pollMs: 1000, timeoutMs: 4000, retryWaitMs: 2000, txSeconds: 30, watchMs: 300, sendingMs: 200_000, horizonMs: 45_000 };

const isLocal = (url: string) => url.startsWith("http://127.0.0.1:");
const decimal = (stroops: bigint) => `${stroops / 10_000_000n}.${(stroops % 10_000_000n).toString().padStart(7, "0")}`;

/** Asks both servers which network they are on. Nothing has been signed before this. */
export async function assertTestnet({ rpcUrl, horizonUrl }: Endpoints): Promise<void> {
  const network = await new rpc.Server(rpcUrl, { timeout: 10_000, allowHttp: isLocal(rpcUrl) }).getNetwork();
  if (network.passphrase !== TESTNET) throw new NetworkRefused("the RPC server's network");
  if ((await getJson(horizonUrl, { tries: 3 }))?.network_passphrase !== TESTNET) throw new NetworkRefused("Horizon's network");
}

/** The Lab's recipients. Their keys come from the server's own key, so nobody else can empty or close them. */
export const labRecipients = (config: LabConfig) =>
  Array.from({ length: RECIPIENTS }, (_, i) => Keypair.fromRawEd25519Seed(createHmac("sha256", config.payonce.rawSecretKey()).update(`payonce-lab/recipient/${i + 1}`).digest()).publicKey());

/** Which recipients do not exist yet, and whether both payers have at least `stroops`. */
export async function readAccounts(config: LabConfig, { horizonUrl }: Endpoints, stroops: bigint) {
  const read = (id: string) => getJson(`${horizonUrl}/accounts/${id}`, { tries: 3 }) as Promise<{ balances: { asset_type: string; balance: string }[] } | null>;
  const rich = async (id: string) => BigInt((await read(id))?.balances.find((b) => b.asset_type === "native")?.balance.replace(".", "") ?? 0) >= stroops;
  const recipients = labRecipients(config);
  const [funds, found] = await Promise.all([Promise.all([rich(config.naive.publicKey()), rich(config.payonce.publicKey())]), Promise.all(recipients.map(read))]);
  return { funded: funds.every(Boolean), missing: recipients.filter((_, i) => !found[i]) };
}

export interface RunOptions {
  config: LabConfig; endpoints: Endpoints; timing: Timing; runNumber: number; missing: string[];
  emit: (event: LabEvent) => void;
  /** Aborted when the visitor leaves. */
  signal: AbortSignal;
}

class OutOfTime extends Error {}

export async function runLab({ config, endpoints, timing, runNumber, missing, emit, signal }: RunOptions): Promise<void> {
  const startedAt = new Date();
  const seed = `lab-${runNumber}`;
  const runId = `${seed}-${startedAt.toISOString()}`;
  const amount = decimal(BASE_STROOPS + BigInt(runNumber % 10_000));
  const recipients = labRecipients(config);
  const payments: Payment[] = recipients.map((to, i) => ({ key: `${runId}:${i + 1}`, to, asset: "native", amount }));
  const payers = { naive: config.naive.publicKey(), payonce: config.payonce.publicKey() };
  const pause = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
  const client = (url: string, timeout: number) =>
    new RpcClient({ rpcUrl: url, networkPassphrase: TESTNET, receiptContract: config.receiptContract, server: new rpc.Server(url, { timeout, allowHttp: isLocal(url) }) });
  const direct = client(endpoints.rpcUrl, 15_000);

  if (missing.length) {
    emit({ type: "note", text: `Creating ${missing.length} accounts for the people to pay. This is only needed once.` });
    await createAccounts({ client: direct, funder: config.payonce, pollMs: timing.pollMs }, missing.map((address) => ({ address, amount: "1" })));
  }
  // Payments up to here belong to earlier runs. The amounts alone would not tell, if the run numbers ever start again.
  const startLedger = await direct.latestLedger();
  emit({ type: "start", runId, seed, startedAt: startedAt.toISOString(), amount, recipients, payers, receiptContract: config.receiptContract, lostReplies: LOST_REPLIES });

  // Both senders wait only through this, so both stop when the time is up or the visitor has gone.
  const deadline = Date.now() + timing.sendingMs;
  const sleep = async (ms: number) => {
    if (signal.aborted || Date.now() + ms > deadline) throw new OutOfTime();
    await pause(ms);
  };

  /** One sender behind a proxy of its own. Both proxies use the same seed and the same rule. */
  async function withFaults(sender: LabSender, indexOf: (hash: string | null) => number | null, work: (rpcClient: StellarClient & TxSource) => Promise<void>): Promise<boolean> {
    const proxy = await startProxy({
      upstream: endpoints.rpcUrl, seed, rules: { sendTransaction: { dropReply: LOST_REPLIES } },
      onCall: (call: { method?: string; txHash?: string; faults?: string[] }) => {
        if (call.method !== "sendTransaction") return;
        const txHash = call.txHash ?? null;
        emit({ type: "send", sender, index: indexOf(txHash), txHash, replyLost: call.faults?.includes("dropReply") ?? false });
      },
    });
    try {
      await work(client(proxy.url, timing.timeoutMs));
      return true;
    } catch (e) {
      if (e instanceof OutOfTime) return false;
      throw e;
    } finally {
      await proxy.stop();
    }
  }

  async function runNaive() {
    let index = 0;
    const known = new Set<string>();
    return withFaults("naive", () => index, async (rpcClient) => {
      const options = {
        rpc: rpcClient, signer: { publicKey: payers.naive, sign: (tx: { sign: (k: Keypair) => void }) => (tx.sign(config.naive), tx) },
        networkPassphrase: TESTNET, done: known, txSeconds: timing.txSeconds, retryWaitMs: timing.retryWaitMs, pollMs: timing.pollMs, sleep,
      };
      const sender = createNaiveSender(options);
      for (index = 0; index < payments.length; index++) {
        emit({ type: "state", sender: "naive", index, state: "PAYING", txHash: null });
        const { state } = await sender.pay(payments[index]);
        emit({ type: "state", sender: "naive", index, state, txHash: null }); // what it believes, which may be wrong
      }
    });
  }

  async function runPayOnce() {
    const store = new MemoryStore();
    const seen = new Map<number, string>();
    let look = () => {};
    let indexOf: (hash: string | null) => number | null = () => null;
    return withFaults("payonce", (hash) => (look(), indexOf(hash)), async (rpcClient) => {
      const payonce = createPayOnce({
        rpc: rpcClient, networkPassphrase: TESTNET, store, mode: "receipt", receiptContract: config.receiptContract, namespace: NAMESPACE,
        signer: { publicKey: payers.payonce, sign: (tx) => (tx.sign(config.payonce), tx) }, pollMs: timing.pollMs, sleep,
      });
      const status = (i: number) => payonce.status((payments[i] as Payment).key);
      indexOf = (hash) => (hash === null ? null : (payments.map((_, i) => i).find((i) => status(i)?.txHash === hash) ?? null));
      look = () => payments.forEach((_, index) => {
        const now = status(index);
        const mark = `${now?.state} ${now?.txHash}`;
        if (!now || seen.get(index) === mark) return;
        seen.set(index, mark);
        emit({ type: "state", sender: "payonce", index, state: now.state, txHash: now.txHash });
      });
      const watch = setInterval(look, timing.watchMs);
      try {
        const items = await payonce.payBatch(payments, { onItem: look });
        const broken = items.find((i) => i.error)?.error;
        if (broken) throw broken;
      } finally {
        clearInterval(watch);
        look();
      }
    });
  }

  // Both to their end, even if one of them breaks: whatever was sent has to be counted.
  const done = await Promise.allSettled([runNaive(), runPayOnce()]);
  if (signal.aborted) return;
  for (const [i, d] of done.entries()) {
    if (d.status === "rejected") emit({ type: "note", text: `${i ? "The app with PayOnce" : "The app without PayOnce"} stopped early, because the network did not answer. The count below is still what Stellar shows.` });
  }

  // ---------- The count, from Horizon alone ----------
  const until = Date.now() + timing.horizonMs;
  const target = (await direct.latestLedger()) + 2;
  while (((await getJson(endpoints.horizonUrl, { tries: 3 }))?.history_latest_ledger ?? 0) < target) {
    if (signal.aborted) return;
    if (Date.now() > until) throw new Error("Horizon did not catch up in time");
    await pause(timing.pollMs);
  }
  const operations = new Map<string, object[]>();
  for (const payer of Object.values(payers)) {
    const all = (await readOperations(endpoints.horizonUrl, payer, { tries: 3 })) as { transaction: { ledger: number } }[];
    operations.set(payer, all.filter((o) => o.transaction.ledger > startLedger));
  }
  const audit = auditOperations(
    {
      runId, network: "testnet", payers: Object.values(payers), complete: false,
      keyNamespace: `${TESTNET}|${NAMESPACE}`, receiptContract: config.receiptContract,
      expected: (["naive", "payonce"] as const).flatMap((group) =>
        payments.map((p) => ({ businessKey: p.key, recipient: p.to, amount: p.amount, asset: p.asset, group, payer: payers[group], mode: group === "naive" ? ("naive" as const) : ("receipt" as const) }))),
    },
    operations,
  );
  const hashes = (group: LabSender, key: string) =>
    (audit.rows as { group: string; businessKey: string; payments: { hash: string }[] }[]).filter((r) => r.group === group && r.businessKey === key).flatMap((r) => r.payments.map((p) => p.hash));
  const counted = (group: LabSender): Counted => {
    const { expected, paidOnce, paidMoreThanOnce, extraPayments, missing: unpaid } = audit.groups[group] as Counted;
    return { expected, paidOnce, paidMoreThanOnce, extraPayments, missing: unpaid };
  };
  emit({
    type: "count", ledger: target, source: endpoints.horizonUrl,
    outOfTime: done.some((d) => d.status === "fulfilled" && !d.value),
    senders: { naive: counted("naive"), payonce: counted("payonce") },
    recipients: payments.map((p) => ({ recipient: p.to, naive: hashes("naive", p.key), payonce: hashes("payonce", p.key) })),
    failed: (audit.failed as { group: LabSender | null; hash: string }[]).flatMap((f) => (f.group ? [{ sender: f.group, hash: f.hash }] : [])),
  });
}
