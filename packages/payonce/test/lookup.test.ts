// The Explorer's live lookups, which run in the visitor's browser, and the reader of the Lab's stream.

import { Address, Keypair, Networks, nativeToScVal, rpc, xdr } from "@stellar/stellar-sdk";
import { describe, expect, it } from "vitest";
import * as lib from "../src/index.js";
import { FAKE_CONTRACT, FakeRpc } from "./support/fake-rpc.js";
import { startWireRpc } from "./support/wire-rpc.js";

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- modules of another workspace
const load = (path: string): Promise<any> => import(/* @vite-ignore */ new URL(`../../../apps/site/lib/${path}`, import.meta.url).href);
const HASH = "ab".repeat(32);
const answers = (status: number, body: unknown, asked: string[] = []) => async (url: string) => (asked.push(url), new Response(JSON.stringify(body), { status }));

describe("a lookup by transaction hash", () => {
  it("reads the result and the ledger from testnet's Horizon, and takes spaces and capitals", async () => {
    const { lookUpTx } = await load("lookup.ts");
    const asked: string[] = [];
    const record = { successful: false, ledger: 7, created_at: "2026-12-25T00:00:00Z", source_account: "GA", fee_charged: "100" };
    expect(await lookUpTx(` ${HASH.toUpperCase()} `, answers(200, record, asked))).toEqual({ hash: HASH, successful: false, ledger: 7, at: record.created_at, payer: "GA", feeStroops: 100 });
    expect(asked).toEqual([`https://horizon-testnet.stellar.org/transactions/${HASH}`]);
  });

  it("tells unknown, busy and unreachable apart, and asks nothing for text that is no hash", async () => {
    const { lookUpTx } = await load("lookup.ts");
    expect(await lookUpTx(HASH, answers(404, {}))).toBeNull();
    await expect(lookUpTx(HASH, answers(429, {}))).rejects.toThrow(/status 429/);
    await expect(lookUpTx(HASH, () => Promise.reject(new Error("offline")))).rejects.toThrow(/did not answer/);
    const asked: string[] = [];
    for (const bad of ["", "abc", `${HASH}/../x`, "G".repeat(64)]) await expect(lookUpTx(bad, answers(200, {}, asked))).rejects.toThrow(/64 characters/);
    expect(asked).toEqual([]);
  });
});

describe("a lookup by payment ID", () => {
  it("makes the same key as the library, and finds the receipt the contract holds", async () => {
    const { ledgerKey, lookUpReceipt } = await load("lookup.ts");
    expect(await ledgerKey("payroll:1", "shop")).toEqual(lib.intentKey(`${Networks.TESTNET}|shop`, "payroll:1"));

    const world = await startWireRpc(new FakeRpc(), 50);
    try {
      const payer = Keypair.random();
      const to = Keypair.random().publicKey();
      const server = new rpc.Server(world.url, { allowHttp: true });
      const payonce = lib.createPayOnce({
        rpc: new lib.RpcClient({ rpcUrl: world.url, networkPassphrase: Networks.TESTNET, receiptContract: FAKE_CONTRACT, server }), networkPassphrase: Networks.TESTNET, store: new lib.MemoryStore(),
        mode: "receipt", receiptContract: FAKE_CONTRACT, signer: { publicKey: payer.publicKey(), sign: (tx) => (tx.sign(payer), tx) }, pollMs: 20,
      });
      const { evidence } = await payonce.pay({ key: "payroll:1", to, asset: "native", amount: "2.50" });
      const get = (_url: string, init: RequestInit) => fetch(world.url, init);
      const question = { paymentId: "payroll:1", payer: payer.publicKey(), contract: FAKE_CONTRACT, namespace: "payonce" };
      expect(await lookUpReceipt(question, get)).toMatchObject({ to, amount: "2.5", ledger: evidence?.receipt?.ledger });
      expect(await lookUpReceipt({ ...question, paymentId: "payroll:2" }, get)).toBeNull();
      expect(await lookUpReceipt({ ...question, namespace: "other" }, get)).toBeNull();
      await expect(lookUpReceipt({ ...question, payer: "G" }, get)).rejects.toThrow(/account address/);
      await expect(lookUpReceipt({ ...question, contract: "C" }, get)).rejects.toThrow(/contract address/);
      await expect(lookUpReceipt(question, answers(200, { result: { error: "no such contract" } }))).rejects.toThrow(/did not answer/);
    } finally {
      await world.stop();
    }
  }, 60_000);
});

describe("a payment that was sent twice", () => {
  const good = "aa".repeat(32);
  const refused = "bb".repeat(32);
  const payer = Keypair.random().publicKey();
  const to = Keypair.random().publicKey();
  const q = { paymentId: "p:1", payer, contract: FAKE_CONTRACT, namespace: "payonce", to, amount: "2.5", hash: good, refused: { hash: refused } };
  const field = (name: string, val: xdr.ScVal) => new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol(name), val });
  const testnet = ({ first = true, second = false, ledger = 7, amount = 25_000_000n, by = payer } = {}) => async (url: string) => {
    const tx = (successful: boolean) => new Response(JSON.stringify({ successful, ledger, created_at: "", source_account: by, fee_charged: "1" }));
    if (url.endsWith(good)) return tx(first);
    if (url.endsWith(refused)) return tx(second);
    const held = xdr.ScVal.scvMap([field("amount", nativeToScVal(amount, { type: "i128" })), field("ledger", nativeToScVal(7, { type: "u32" })), field("to", new Address(to).toScVal()), field("token", new Address(FAKE_CONTRACT).toScVal())]);
    return new Response(JSON.stringify({ result: { results: [{ xdr: held.toXdr("base64") }] } }));
  };
  const read = async (get: unknown) => {
    const { readTries } = await load("lookup.ts");
    const seen: object[] = [];
    return { seen, end: await readTries(q, (part: object) => seen.push(part), get).then(() => "good", () => "bad") };
  };

  it("gives each part as its answer comes, and ends well only if all of them fit", async () => {
    const { seen, end } = await read(testnet());
    expect(end).toBe("good");
    expect(Object.assign({}, ...seen)).toEqual({ first: true, refused: true, to, amount: "2.5" });
    expect(seen).toHaveLength(3);
  });

  it.each([
    ["the first try failed", { first: false }, "first"], ["the second try went through", { second: true }, "refused"], ["the receipt has another amount", { amount: 1n }, "amount"],
    ["another account sent them", { by: to }, "first"], ["the receipt is of another ledger", { ledger: 8 }, null],
  ])("does not end well when %s", async (_why, change, never) => {
    const { seen, end } = await read(testnet(change));
    expect(end).toBe("bad");
    if (never) expect(Object.assign({}, ...seen)).not.toHaveProperty(never);
  });

  it("does not end well without an answer", async () => {
    expect(await read(() => Promise.reject(new Error("offline")))).toEqual({ seen: [], end: "bad" });
  });
});

it("the Lab's stream is read line by line, however it is cut, letters of more than one byte too", async () => {
  const { readLines } = await load("lines.ts");
  const bytes = new TextEncoder().encode('{"a":"é"}\n{"b":2}\n\n{"c":3}');
  for (const size of [1, 2, 5, bytes.length]) {
    const lines: string[] = [];
    const body = new ReadableStream({ start(c) { for (let i = 0; i < bytes.length; i += size) c.enqueue(bytes.slice(i, i + size)); c.close(); } });
    await readLines(body, (l: string) => lines.push(l));
    expect(lines).toEqual(['{"a":"é"}', '{"b":2}', '{"c":3}']);
  }
});
