import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Keypair, Networks, StrKey, type Transaction } from "@stellar/stellar-sdk";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { UsageError, assertServerIsTestnet, parseConfig } from "../src/cli/config.js";
import { contractIdFor, deployReceipt, type DeployServer } from "../src/cli/deploy.js";
import { run } from "../src/cli/run.js";
import { RpcClient, SqliteStore, createPayOnce, txHashHex } from "../src/index.js";
import { bundledWasm } from "../src/receipt-wasm.js";
import { FAKE_CONTRACT, FakeRpc } from "./support/fake-rpc.js";
import { startWireRpc } from "./support/wire-rpc.js";

const payer = Keypair.random();
const PAYEE = Keypair.random().publicKey();
const valid = { network: "testnet", rpcUrl: "https://rpc.example", mode: "classic", store: "p.sqlite" };

let cwd: string;
let fake: FakeRpc;
let wire: Awaited<ReturnType<typeof startWireRpc>>;
beforeEach(async () => {
  cwd = mkdtempSync(join(tmpdir(), "payonce-cli-"));
  fake = new FakeRpc();
  wire = await startWireRpc(fake, 50);
});
afterEach(async () => {
  await wire.stop();
  rmSync(cwd, { recursive: true, force: true });
});

/** Run a command in the test folder. No secret key unless one is given. */
async function cli(args: string[], env: Record<string, string> = {}) {
  const lines: string[] = [];
  const add = (l: string) => void lines.push(l);
  const code = await run(args, { cwd, env, out: add, err: add });
  return { code, out: lines.join("\n") };
}
const configFile = () => join(cwd, "payonce.config.json");
const secret = { PAYONCE_SECRET: payer.secret() };

describe("payonce init", () => {
  it("checks the RPC server and writes the config", async () => {
    const r = await cli(["init", "--rpc-url", wire.url, "--receipt-contract", FAKE_CONTRACT]);
    expect(r).toMatchObject({ code: 0, out: expect.stringMatching(/testnet, ledger \d+/) });
    expect(JSON.parse(readFileSync(configFile(), "utf8"))).toEqual({
      network: "testnet", rpcUrl: wire.url, mode: "receipt", receiptContract: FAKE_CONTRACT, store: "payonce.sqlite",
    });
  });

  it("writes nothing when the RPC server does not answer", async () => {
    expect((await cli(["init", "--rpc-url", "http://127.0.0.1:1"])).code).toBe(1);
    expect(existsSync(configFile())).toBe(false);
  });

  it("does not replace a config without --force", async () => {
    writeFileSync(configFile(), "mine");
    expect(await cli(["init", "--rpc-url", wire.url])).toMatchObject({ code: 2, out: expect.stringMatching(/--force/) });
    expect(readFileSync(configFile(), "utf8")).toBe("mine");
    expect((await cli(["init", "--rpc-url", wire.url, "--force"])).code).toBe(0);
  });

  it("never writes or repeats a secret key", async () => {
    for (const args of [["--namespace", payer.secret()], ["--namespace", `S${payer.secret()}`], ["--rpc-url", `https://rpc.example/${payer.secret()}`], [payer.secret()]]) {
      const r = await cli(["init", ...args], secret);
      expect(r.code).toBe(2);
      expect(r.out).not.toContain(payer.secret());
    }
    expect((await cli(["init", "--rpc-url", wire.url], secret)).code).toBe(0);
    expect(readdirSync(cwd)).toEqual(["payonce.config.json"]);
    expect(readFileSync(configFile(), "utf8")).not.toContain(payer.secret());
  });
});

describe("mainnet refusal", () => {
  it("every command that takes a network refuses mainnet, before using the network", async () => {
    for (const command of ["init", "deploy-receipt"]) {
      for (const name of ["mainnet", "public", "PUBNET"]) {
        expect(await cli([command, "--network", name], secret)).toMatchObject({ code: 2, out: expect.stringMatching(/mainnet is refused/) });
      }
    }
    expect(existsSync(configFile())).toBe(false);
  });

  it("a config edited to mainnet is refused", async () => {
    writeFileSync(configFile(), JSON.stringify({ ...valid, network: "mainnet" }));
    for (const args of [["status", "k"], ["resume"]]) {
      expect(await cli(args, secret)).toMatchObject({ code: 2, out: expect.stringMatching(/mainnet is refused/) });
    }
  });

  it("an RPC server that is not on testnet is refused, whatever the config says", async () => {
    const on = (passphrase: string) => assertServerIsTestnet({ getNetwork: async () => ({ passphrase, protocolVersion: "30" }) } as never);
    await expect(on(Networks.PUBLIC)).rejects.toThrow(/mainnet is refused/);
    await expect(on("Standalone Network")).rejects.toThrow(/not on testnet/);
    await expect(on(Networks.TESTNET)).resolves.toBeUndefined();
  });
});

describe("config", () => {
  it.each([
    [{ ...valid, network: "futurenet" }, /network/],
    [{ ...valid, rpcUrl: "http://rpc.example" }, /https/],
    [{ ...valid, rpcUrl: "https://user:pw@rpc.example" }, /without a user name/],
    [{ ...valid, rpcUrl: "nope" }, /rpcUrl/],
    [{ ...valid, mode: "fast" }, /mode/],
    [{ ...valid, receiptContract: PAYEE }, /contract address/],
    [{ ...valid, store: "" }, /store/],
    [{ ...valid, namespace: "" }, /namespace/],
    [{ ...valid, recieptContract: FAKE_CONTRACT }, /unknown config field "recieptContract"/],
    [[], /JSON object/],
  ])("refuses %j", (value, message) => {
    expect(() => parseConfig(value)).toThrow(UsageError);
    expect(() => parseConfig(value)).toThrow(message);
  });

  it("explains a missing or broken config", async () => {
    expect(await cli(["status", "k"])).toMatchObject({ code: 2, out: expect.stringMatching(/payonce init/) });
    writeFileSync(configFile(), "{");
    expect(await cli(["status", "k"])).toMatchObject({ code: 2, out: expect.stringMatching(/not valid JSON/) });
  });
});

describe("payonce status and resume", () => {
  /** An app that saved a payment and stopped before finishing it. */
  async function openPayment() {
    writeFileSync(configFile(), JSON.stringify({ ...valid, rpcUrl: wire.url }));
    const store = new SqliteStore(join(cwd, "p.sqlite"));
    const stop = Object.assign(new RpcClient({ rpcUrl: wire.url, networkPassphrase: Networks.TESTNET, server: {} as never }), {
      accountSequence: () => Promise.reject(new Error("stopped")),
    });
    const app = createPayOnce({
      rpc: stop, networkPassphrase: Networks.TESTNET, store, mode: "classic",
      signer: { publicKey: payer.publicKey(), sign: (tx) => (tx.sign(payer), tx) },
    });
    await expect(app.pay({ key: "order-1", to: PAYEE, asset: "native", amount: "2.5" })).rejects.toThrow("stopped");
    store.close();
  }

  it("resume finishes an open payment once, and status shows it without a secret key", async () => {
    await openPayment();
    expect(await cli(["status", "order-1"])).toMatchObject({ code: 0, out: "order-1: INTENT_SAVED" });

    const resumed = await cli(["resume"], secret);
    expect(resumed).toMatchObject({ code: 0, out: expect.stringMatching(/order-1: CONFIRMED[^]*result: txSuccess/) });
    expect(resumed.out).not.toContain(payer.secret());
    expect(fake.history()).toHaveLength(1);

    const [landed] = fake.history();
    expect((await cli(["status", "order-1"])).out).toContain(`explorer/testnet/tx/${landed?.hash}`);
    expect(await cli(["resume"], secret)).toMatchObject({ code: 0, out: expect.stringMatching(/nothing to resume/) });
    expect(fake.history()).toHaveLength(1);
  }, 20_000);

  it("resume exits 1 when a payment stays open or needs attention", async () => {
    await openPayment();
    const other = await cli(["resume"], { PAYONCE_SECRET: Keypair.random().secret() });
    expect(other).toMatchObject({ code: 1, out: expect.stringMatching(/order-1: still open: .*different configuration/) });
    expect(fake.history()).toHaveLength(0);
  });

  it("resume asks for the secret key, in the environment only", async () => {
    await openPayment();
    expect(await cli(["resume"])).toMatchObject({ code: 2, out: expect.stringMatching(/PAYONCE_SECRET/) });
    const bad = await cli(["resume"], { PAYONCE_SECRET: `${payer.secret()}X` });
    expect(bad).toMatchObject({ code: 2, out: expect.stringMatching(/not a valid/) });
    expect(bad.out).not.toContain(payer.secret());
  });

  it("a wrong store path is an error, not an empty store", async () => {
    writeFileSync(configFile(), JSON.stringify(valid));
    expect(await cli(["status", "k"])).toMatchObject({ code: 2, out: expect.stringMatching(/no store at p.sqlite/) });
    expect(readdirSync(cwd)).toEqual(["payonce.config.json"]);
  });

  it("status exits 1 for a key that is not there", async () => {
    await openPayment();
    expect(await cli(["status", "order-2"])).toMatchObject({ code: 1, out: expect.stringMatching(/no payment with key "order-2"/) });
  });
});

describe("arguments", () => {
  it.each([
    [["pay"], /unknown command "pay"/],
    [["init", "--mod", "classic"], /--mod/],
    [["init", "extra"], /extra/],
    [["status"], /usage/],
    [["status", "a", "b"], /usage/],
    [["resume", "--force"], /--force/],
    [["deploy-receipt"], /--network testnet/],
    [["deploy-receipt", "--network", "testnet"], /PAYONCE_SECRET/],
    [["audit"], /usage: payonce audit --manifest/],
    [["audit", "--manifest", "nowhere.json"], /cannot read the manifest/],
    [["audit", "--manifest", "x", "--horizon-url", "http://example.com"], /--horizon-url must be an https/],
    [["chaos", "--network", "mainnet"], /mainnet is refused/],
    [["chaos", "--payments", "many"], /--payments must be a whole number/],
    [["chaos", "--scenarios", "S9"], /unknown scenario "S9"/],
    [["chaos", "--rpc-url", "ftp://x"], /--rpc-url must be an https/],
    [["chaos", "--receipt-contract", "nope"], /--receipt-contract must be/],
    [[], /payonce init/],
  ])("%j exits 2 and says why", async (args, message) => {
    expect(await cli(args)).toMatchObject({ code: 2, out: expect.stringMatching(message) });
  });

  it("the built command runs", async () => {
    const file = fileURLToPath(new URL("../.test-build/cli.js", import.meta.url));
    const child = spawn(process.execPath, [file, "--help"], { cwd });
    let out = "";
    child.stdout.on("data", (d) => (out += d));
    expect(await new Promise((r) => child.on("close", r))).toBe(0);
    expect(out).toMatch(/^payonce: exactly-once/);
  }, 20_000);
});

describe("payonce deploy-receipt", () => {
  const wasm = bundledWasm();
  const pause = async () => {};

  /** Knows which ledger entries exist; every transaction creates the next one unless told otherwise. */
  function server(outcomes: ("SUCCESS" | "FAILED" | "LOST")[] = []) {
    const entries = new Set<string>();
    const wanted: string[] = [];
    const sent: Transaction[] = [];
    const hashes = new Map<string, "SUCCESS" | "FAILED" | "LOST">();
    let ledger = 1000;
    const stub = {
      getLatestLedger: async () => ({ sequence: ledger }),
      getLedgerEntries: async (key: { type: string; toXdr(f: "base64"): string }) => {
        if (key.type === "account") return { entries: [{ val: { type: "account", value: { seqNum: 1n } } }] };
        const id = key.toXdr("base64");
        if (!entries.has(id)) wanted.push(id);
        return { entries: entries.has(id) ? [{}] : [] };
      },
      prepareTransaction: async (tx: Transaction) => tx,
      sendTransaction: async (tx: Transaction) => {
        sent.push(tx);
        const hash = txHashHex(tx);
        if (!hashes.has(hash)) hashes.set(hash, outcomes.shift() ?? "SUCCESS");
        if (hashes.get(hash) === "SUCCESS") wanted.splice(0).forEach((id) => entries.add(id));
        throw new Error("reply lost"); // must not matter
      },
      getTransaction: async (hash: string) => {
        ledger += 10;
        const status = hashes.get(hash);
        return status === "LOST" ? { status: "NOT_FOUND", latestLedger: ledger } : { status, latestLedger: ledger, resultXdr: { result: { type: "txFailed" } } };
      },
    };
    return { stub: stub as unknown as DeployServer, sent, distinct: () => new Set(sent.map(txHashHex)).size };
  }

  it("bundles exactly the contract recorded in docs/proof", () => {
    const record = readFileSync(new URL("../../../docs/proof/receipt-contract-token.md", import.meta.url), "utf8");
    expect(record).toContain(`Wasm hash: \`${createHash("sha256").update(wasm).digest("hex")}\``);
  });

  it("uploads, creates, and finds the same contract when run again", async () => {
    const { stub, distinct } = server();
    const first = await deployReceipt(stub, payer, wasm, pause);
    expect(first.transactions.map((t) => t.step)).toEqual(["upload", "create"]);
    expect(StrKey.isValidContract(first.contractId)).toBe(true);
    const again = await deployReceipt(stub, payer, wasm, pause);
    expect(again).toEqual({ ...first, transactions: [] });
    expect(distinct()).toBe(2);
  });

  it("gives every deployer a contract of their own", () => {
    const salt = new Uint8Array(32);
    expect(contractIdFor(payer.publicKey(), salt)).not.toBe(contractIdFor(PAYEE, salt));
  });

  it("gives up, instead of waiting for ever, when the RPC server stops answering", async () => {
    const { stub, distinct } = server();
    stub.getTransaction = () => Promise.reject(new Error("503"));
    await expect(deployReceipt(stub, payer, wasm, pause)).rejects.toThrow(/stopped answering.*safe to run this again/);
    expect(distinct()).toBe(1);
  });

  it("stops on a failed transaction, and resends the same bytes until a lost one has expired", async () => {
    await expect(deployReceipt(server(["FAILED"]).stub, payer, wasm, pause)).rejects.toThrow(/failed: txFailed/);
    const lost = server(["LOST"]);
    await expect(deployReceipt(lost.stub, payer, wasm, pause)).rejects.toThrow(/safe to run this again/);
    expect(lost.sent.length).toBeGreaterThan(1);
    expect(lost.distinct()).toBe(1);
  });
});
