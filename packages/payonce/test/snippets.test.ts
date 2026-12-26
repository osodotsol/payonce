// The two code samples on the site, run as they are shown. The confirmation comes late in both: the payment
// lands, but the RPC node that is asked does not know it yet, as a lagging node does.

import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Keypair, Networks, rpc } from "@stellar/stellar-sdk";
import { afterEach, beforeEach, expect, it } from "vitest";
import { RpcClient, SqliteStore, type PayResult } from "../src/index.js";
import { FakeRpc } from "./support/fake-rpc.js";
import { startWireRpc } from "./support/wire-rpc.js";

const SNIPPETS = new URL("../../../apps/site/snippets/", import.meta.url);
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- plain JavaScript modules
const load = (name: string): Promise<any> => import(/* @vite-ignore */ new URL(name, SNIPPETS).href);

const keypair = Keypair.random();
const to = Keypair.random().publicKey();
let fake: FakeRpc;
let ledger: Awaited<ReturnType<typeof startWireRpc>>;
let dir: string;

/** Knows nothing of the first transaction for its first `late` lookups. Everything else is the real client. */
class LateServer extends rpc.Server {
  asked = 0;
  first: string | undefined;
  constructor(url: string, private readonly late: number) {
    super(url, { allowHttp: true });
  }
  override async getTransaction(hash: string) {
    this.first ??= hash;
    const reply = await super.getTransaction(hash);
    if (hash !== this.first || this.asked++ >= this.late) return reply;
    return { ...reply, status: rpc.Api.GetTransactionStatus.NOT_FOUND } as rpc.Api.GetMissingTransactionResponse;
  }
}

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), "payonce-snippets-test-"));
  fake = new FakeRpc();
  ledger = await startWireRpc(fake, 100);
});
afterEach(async () => {
  await ledger.stop();
  rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});
const paid = () => fake.history().filter((t) => t.status === "SUCCESS").length;

it("before: a late confirmation makes the retry pay twice", async () => {
  const { payWithRetry } = await load("before.mjs");
  const server = new LateServer(ledger.url, 5);
  const hash = await payWithRetry(server, keypair, { to, amount: "25" });
  expect(hash).not.toBe(server.first); // it reports one payment
  expect(paid()).toBe(2); // the ledger has two
}, 120_000);

it("after: under the same late confirmation, and asked again after a restart, PayOnce pays once", async () => {
  const { connect, payPerson } = await load("after.mjs");
  const server = new LateServer(ledger.url, 5);
  const networkPassphrase = Networks.TESTNET;
  const payment = { key: "payroll-2026-12:emp-23", to, amount: "25" };
  const results: PayResult[] = [];
  for (let start = 0; start < 2; start++) {
    const store = new SqliteStore(join(dir, "payments.sqlite"));
    try {
      const payonce = await connect({ rpc: new RpcClient({ rpcUrl: ledger.url, networkPassphrase, server }), store, networkPassphrase, keypair });
      results.push(await payPerson(payonce, payment), await payPerson(payonce, payment));
    } finally {
      store.close();
    }
  }
  expect(results.map((r) => r.state)).toEqual(Array(4).fill("CONFIRMED"));
  expect(new Set(results.map((r) => r.evidence?.txHash)).size).toBe(1);
  expect(server.asked).toBeGreaterThan(5);
  expect(paid()).toBe(1);
}, 120_000);

it("short: the five lines on the landing page, run twice, pay once", async () => {
  const { payShort } = await load("short.mjs");
  const networkPassphrase = Networks.TESTNET;
  for (let start = 0; start < 2; start++) {
    const store = new SqliteStore(join(dir, "payments.sqlite"));
    try {
      const server = new rpc.Server(ledger.url, { allowHttp: true });
      const signer = { publicKey: keypair.publicKey(), sign: (tx: { sign: (k: Keypair) => void }) => (tx.sign(keypair), tx) };
      expect(await payShort({ rpc: new RpcClient({ rpcUrl: ledger.url, networkPassphrase, server }), store, networkPassphrase, signer, mode: "classic" }, to)).toBe("CONFIRMED");
    } finally {
      store.close();
    }
  }
  expect(paid()).toBe(1);
  const { shownParts } = await import(/* @vite-ignore */ new URL("../lib/snippets.ts", SNIPPETS).href);
  const shown = shownParts(readFileSync(new URL("short.mjs", SNIPPETS), "utf8").replaceAll("\r\n", "\n"), "short") as string;
  expect(shown.split("\n")).toHaveLength(5);
  expect(shown).not.toMatch(/^ |region/m);
}, 120_000);

it("the site shows these files, not a copy", () => {
  expect(readFileSync(new URL("../lib/site.ts", SNIPPETS), "utf8")).toContain('join(process.cwd(), "snippets", `${name}.mjs`)');
});
