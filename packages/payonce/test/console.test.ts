// The example app in apps/console: its list reader, and the real server on a pretend testnet, killed in the middle.

import { spawn, type ChildProcess } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { createServer, request } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Asset, Keypair, Networks, StrKey, rpc } from "@stellar/stellar-sdk";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import * as lib from "../src/index.js";
import { FakeRpc } from "./support/fake-rpc.js";
import { startWireRpc } from "./support/wire-rpc.js";

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- plain JavaScript modules
const load = (path: string): Promise<any> => import(/* @vite-ignore */ new URL(`../../../apps/console/${path}`, import.meta.url).href);
const payer = Keypair.random();
const [A, B] = [Keypair.random().publicKey(), Keypair.random().publicKey()];

describe("the payout list", () => {
  const read = async (text: string, mode = "classic") => (await load("lib/csv.mjs")).readPayouts(text, { payer: payer.publicKey(), mode });

  it("reads quotes, commas and line breaks in quotes, CRLF, a byte order mark, any column order and empty lines", async () => {
    const { rows, problems } = await read(`\uFEFFName,ID,amount,address\r\n"Okafor, ""Ben""",p-1, 12.50 ,${A}\r\n\r\n"Two\nlines",p-2,8,${B}\r\n`);
    expect(problems).toEqual([]);
    expect(rows).toEqual([
      { id: "p-1", name: 'Okafor, "Ben"', address: A, amount: "12.50", asset: "native" },
      { id: "p-2", name: "Two\nlines", address: B, amount: "8", asset: "native" },
    ]);
  });

  it.each<[string, string, RegExp]>([
    ["no header", `p-1,Ada,${A},5`, /missing: id, name, address, amount/],
    ["an unknown column", `id,name,address,amount,memo\n1,a,${A},5,x`, /unknown column: memo/],
    ["no payments", "id,name,address,amount\n", /no payments/],
    ["the same id twice", `id,name,address,amount\n1,a,${A},5\n1,b,${B},5`, /line 3: id "1" is already used on line 2/],
    ["an empty id", `id,name,address,amount\n,a,${A},5`, /line 2: id is empty/],
    ["a bad address", "id,name,address,amount\n1,a,GABC,5", /line 2: address must be a Stellar account address/],
    ["a bad amount", `id,name,address,amount\n1,a,${A},"1,000"`, /line 2: amount must be a decimal string/],
    ["zero", `id,name,address,amount\n1,a,${A},0`, /more than zero/],
    ["too few fields", `id,name,address,amount\n1,a,${A}`, /line 2: 3 fields, but there are 4 columns/],
    ["an open quote", `id,name,address,amount\n1,"a,${A},5`, /line 2: a quote is opened but never closed/],
  ])("refuses the whole file for %s", async (_name, text, why) => {
    const { rows, problems } = await read(text);
    expect(rows).toEqual([]);
    expect(problems.join("\n")).toMatch(why);
  });

  it("refuses to pay the receipt contract, or a token's own contract: money sent there is lost", async () => {
    const receiptContract = StrKey.encodeContract(Buffer.alloc(32, 7));
    const other = StrKey.encodeContract(Buffer.alloc(32, 8));
    const usd = `USD:${B}`;
    const list = async (address: string, asset: string) =>
      (await load("lib/csv.mjs")).readPayouts(`id,name,address,amount,asset\n1,a,${address},5,${asset}`, { payer: payer.publicKey(), mode: "receipt", receiptContract });
    expect((await list(receiptContract, "native")).problems).toEqual([expect.stringMatching(/line 2: address is the receipt contract/)]);
    expect((await list(Asset.native().contractId(Networks.TESTNET), "native")).problems).toEqual([expect.stringMatching(/line 2: address is the token's own contract/)]);
    expect((await list(new Asset("USD", B).contractId(Networks.TESTNET), usd)).problems).toEqual([expect.stringMatching(/line 2: address is the token's own contract/)]);
    expect((await list(other, usd)).problems).toEqual([]);
  });

  it("points out an address that is paid under two ids, and allows it", async () => {
    const { rows, notes } = await read(`id,name,address,amount\n1,a,${A},5\n2,a,${A},5`);
    expect(rows).toHaveLength(2);
    expect(notes).toEqual([expect.stringMatching(/line 3 pays the same address as line 2/)]);
  });
});

describe("the console on a pretend testnet", () => {
  interface Row { id: string; state: string; reason: string | null; evidence: { txHash: string } | null }
  let dir: string;
  let fake: FakeRpc;
  let ledger: Awaited<ReturnType<typeof startWireRpc>>;
  let port: number;
  let child: ChildProcess;
  let output: string;

  const base = () => `http://127.0.0.1:${port}`;
  const batch = async () => (await (await fetch(`${base()}/api/batch`)).json()) as { finished: boolean; rows: Row[] };
  const post = (path: string, body?: string) => fetch(base() + path, { method: "POST", headers: { "x-payout-console": "1" }, body });
  const csv = (rows: [string, string, string][]) => ["id,name,address,amount", ...rows.map(([id, to, amount]) => `${id},x,${to},${amount}`)].join("\n");
  const exited = (c: ChildProcess) => new Promise<number | null>((r) => (c.exitCode !== null || c.signalCode !== null ? r(c.exitCode) : c.once("exit", r)));

  async function until<T>(read: () => Promise<T>, done: (v: T) => boolean): Promise<T> {
    for (const end = Date.now() + 150_000; ; await new Promise((r) => setTimeout(r, 20))) {
      const v = await read().catch(() => undefined);
      if (v !== undefined && done(v)) return v;
      if (Date.now() > end) throw new Error(`waited too long; last seen: ${JSON.stringify(v)}\n${output}`);
    }
  }

  function launch(env: Record<string, string> = {}) {
    const hook = new URL("./support/use-test-build.mjs", import.meta.url).href;
    const c = spawn(process.execPath, ["--import", hook, fileURLToPath(new URL("../../../apps/console/server.mjs", import.meta.url))], {
      env: { ...process.env, NETWORK_PASSPHRASE: "", RECEIPT_CONTRACT: "", PAYER_SECRET: payer.secret(), RPC_URL: ledger.url, PORT: String(port), CONSOLE_DATA: dir, POLL_MS: "25", LOCK_TTL_MS: "600", ...env },
    });
    for (const stream of [c.stdout, c.stderr]) stream.on("data", (d) => { output += d; });
    return c;
  }
  async function start(env?: Record<string, string>) {
    child = launch(env);
    await until(batch, () => true);
  }

  beforeEach(async () => {
    dir = mkdtempSync(join(tmpdir(), "payonce-console-test-"));
    output = "";
    fake = new FakeRpc();
    ledger = await startWireRpc(fake, 100);
    const probe = createServer().listen(0, "127.0.0.1");
    await new Promise((r) => probe.once("listening", r));
    port = (probe.address() as AddressInfo).port;
    await new Promise((r) => probe.close(r));
  });
  afterEach(async () => {
    if (child) {
      child.kill("SIGKILL");
      await exited(child);
    }
    await ledger.stop();
    rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  });

  const landed = () => fake.history().filter((t) => t.status === "SUCCESS");

  it("goes on after its process is killed, and never pays a row twice", async () => {
    const rows = Array.from({ length: 8 }, (_, i): [string, string, string] => [`p-${i + 1}`, Keypair.random().publicKey(), `${i + 1}.5`]);
    await start();
    expect((await post("/api/batch", csv(rows))).status).toBe(200);
    expect((await batch()).rows.map((r) => r.state)).toEqual(rows.map(() => "NOT_STARTED"));
    expect((await post("/api/pay")).status).toBe(202);

    // Killed hard, with some rows paid and some not.
    const middle = await until(batch, (b) => b.rows.some((r) => r.state === "CONFIRMED"));
    expect(middle.finished).toBe(false);
    child.kill("SIGKILL");
    await exited(child);
    expect(landed().length).toBeLessThan(rows.length);

    await start(); // nobody presses anything
    const end = await until(batch, (b) => b.finished);
    expect(end.rows.map((r) => r.state)).toEqual(rows.map(() => "CONFIRMED"));
    expect(landed()).toHaveLength(rows.length);
    expect(new Set(end.rows.map((r) => r.evidence?.txHash)).size).toBe(rows.length);

    // The same file again, with one amount changed: nothing is sent.
    const changed = rows.map(([id, to, amount], i): [string, string, string] => [id, to, i === 0 ? "999" : amount]);
    expect((await post("/api/batch", csv(changed))).status).toBe(200);
    await post("/api/pay");
    const again = await until(batch, (b) => b.finished);
    expect(again.rows[0]).toMatchObject({ state: "REFUSED", reason: expect.stringMatching(/id was already used/) });
    expect(again.rows.slice(1).every((r) => r.state === "CONFIRMED")).toBe(true);
    expect(landed()).toHaveLength(rows.length);

    const proof = (await (await fetch(`${base()}/api/proof`)).json()) as { payments: { txHash: string | null }[] };
    const hashes = new Set(landed().map((t) => t.hash));
    expect(proof.payments.slice(1).every((p) => hashes.has(p.txHash as string))).toBe(true);

    // The key is nowhere it could be read from.
    for (const name of readdirSync(dir)) expect(readFileSync(join(dir, name)).includes(payer.secret())).toBe(false);
    expect(output + JSON.stringify([proof, again])).not.toContain(payer.secret());
  }, 300_000);

  it("refuses a new list while one is open, and requests from other websites", async () => {
    await start();
    await post("/api/batch", csv([["1", A, "5"], ["2", B, "5"]]));
    expect((await fetch(`${base()}/api/pay`, { method: "POST" })).status).toBe(403);
    const status = await new Promise((resolve) => request({ host: "127.0.0.1", port, path: "/api/batch", headers: { host: "evil.example" } }, (res) => resolve(res.resume().statusCode)).end());
    expect(status).toBe(403);
    expect((await batch()).rows.map((r) => r.state)).toEqual(["NOT_STARTED", "NOT_STARTED"]);
    await post("/api/pay");
    expect((await post("/api/batch", csv([["3", A, "5"]]))).status).toBe(409);
    await until(batch, (b) => b.finished);
  }, 300_000);

  it("shows a payment that somebody else sent again as paid twice, counted on the ledger", async () => {
    await start({ HORIZON_URL: ledger.url });
    for (const font of ["newsreader", "public-sans"]) expect((await fetch(`${base()}/${font}.woff2`)).headers.get("content-type")).toBe("font/woff2");
    const seen = async () => (await (await fetch(`${base()}/api/batch`)).json()) as { running: boolean; banner: string; summary: { paidOnce: number; paidTwice: number; counted: { state: string } | null } };
    const counted = (b: Awaited<ReturnType<typeof seen>>) => !b.running && b.summary.counted?.state === "done";
    await post("/api/batch", csv([["1", A, "5"], ["2", B, "6"]]));
    await post("/api/pay");
    expect((await until(seen, counted)).summary).toMatchObject({ paidOnce: 2, paidTwice: 0 });

    const intruder = lib.createPayOnce({
      rpc: new lib.RpcClient({ rpcUrl: ledger.url, networkPassphrase: Networks.TESTNET, server: new rpc.Server(ledger.url, { allowHttp: true }) }),
      networkPassphrase: Networks.TESTNET, store: new lib.MemoryStore(), mode: "classic", pollMs: 25, namespace: "intruder",
      signer: { publicKey: payer.publicKey(), sign: (tx) => (tx.sign(payer), tx) },
    });
    await intruder.pay({ key: "again", to: A, asset: "native", amount: "5" });
    await post("/api/pay");
    const after = await until(seen, (b) => counted(b) && b.summary.paidTwice > 0);
    expect(after).toMatchObject({ banner: "2 already paid. 0 sent. 0 XLM moved.", summary: { paidOnce: 1, paidTwice: 1 } });
  }, 300_000);

  it.each<[string, Record<string, string>, RegExp]>([
    ["mainnet", { NETWORK_PASSPHRASE: Networks.PUBLIC }, /testnet only/],
    ["no key", { PAYER_SECRET: "" }, /PAYER_SECRET is not set/],
    ["a wrong key", { PAYER_SECRET: "SNOTAKEY" }, /not a valid Stellar secret key/],
  ])("does not start with %s", async (_name, env, why) => {
    child = launch(env);
    expect(await exited(child)).toBe(2);
    expect(output).toMatch(why);
    expect(output).not.toContain("SNOTAKEY");
  }, 180_000);
});
