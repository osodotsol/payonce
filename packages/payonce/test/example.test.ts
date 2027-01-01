// examples/pay-twice.mjs on a pretend ledger: what it prints, and that the ledger agrees.

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Networks, rpc } from "@stellar/stellar-sdk";
import { afterEach, beforeEach, expect, it } from "vitest";
import { RpcClient } from "../src/index.js";
import { FakeRpc } from "./support/fake-rpc.js";
import { startWireRpc } from "./support/wire-rpc.js";

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- a plain JavaScript module
const load = (): Promise<any> => import(/* @vite-ignore */ new URL("../../../examples/pay-twice.mjs", import.meta.url).href);
const CONTRACT = "CCK7RB24JOGQBAPK6UHJOZ7I7YZWXAORWHSSWI3O3HZITCRMN5CDLCJU";

let fake: FakeRpc;
let ledger: Awaited<ReturnType<typeof startWireRpc>>;
let dir: string;
beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), "payonce-example-test-"));
  fake = new FakeRpc();
  ledger = await startWireRpc(fake, 100);
});
afterEach(async () => {
  await ledger.stop();
  rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

it("pays once for the same payment asked twice, says so, counts 1 on Horizon, and prints no secret", async () => {
  const { example } = await load();
  const server = new rpc.Server(ledger.url, { allowHttp: true });
  const client = new RpcClient({ rpcUrl: ledger.url, networkPassphrase: Networks.TESTNET, receiptContract: CONTRACT, server });
  const sentAfterFirst: string[] = [];
  const lines: string[] = [];
  const send = client.send.bind(client);
  client.send = (signedXdr) => {
    if (lines.length >= 3) sentAfterFirst.push(signedXdr);
    return send(signedXdr);
  };
  const payments = await example({ rpc: client, horizonUrl: ledger.url, friendbotUrl: ledger.url, file: join(dir, "payments.sqlite"), pauseMs: 20, say: (l: string) => lines.push(l) });

  const landed = fake.history();
  expect(landed.map((t) => t.status)).toEqual(["SUCCESS"]);
  expect(sentAfterFirst).toEqual([]); // "Nothing sent" is true
  expect(payments).toBe(1);
  expect(lines).toHaveLength(5);
  expect(lines[0]).toMatch(/^1\. New payer: +G[A-Z2-7]{55}$/);
  expect(lines[1]).toMatch(/^2\. New recipient: +G[A-Z2-7]{55}$/);
  expect(lines[2]).toBe(`3. Pay 1 XLM: CONFIRMED\n   https://stellar.expert/explorer/testnet/tx/${landed[0]?.hash}`);
  expect(lines[3]).toBe("4. Same payment again: already paid. Nothing sent.");
  expect(lines[4]).toBe("5. Horizon: 1 payment to the recipient");
  expect(lines.join("\n")).not.toMatch(/(?<![A-Z2-7])S[A-Z2-7]{55}(?![A-Z2-7])/);
}, 60_000);
