// The payonce command. Exit codes: 0 done, 1 it failed or a payment needs attention, 2 wrong usage or
// refused.

import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { parseArgs, type ParseArgsConfig } from "node:util";
import { Keypair, Networks, StrKey } from "@stellar/stellar-sdk";
import { RpcClient } from "../client.js";
import { createPayOnce, type PayOnce, type PayResult } from "../engine.js";
import { State } from "../model.js";
import { bundledWasm } from "../receipt-wasm.js";
import { SqliteStore } from "../sqlite-store.js";
import type { Signer } from "../tx.js";
import type { ChaosParts } from "./chaos.js";
import { DEFAULT_RPC_URL, UsageError, assertNoSecret, assertServerIsTestnet, assertTestnet, checkUrl, connect, parseConfig, plain, readConfig, writeConfig, type Config } from "./config.js";
import { deployReceipt } from "./deploy.js";

export interface Io {
  cwd: string;
  env: Record<string, string | undefined>;
  out: (line: string) => void;
  err: (line: string) => void;
  /** Tests only. */
  chaos?: ChaosParts;
}

const HELP = `payonce: exactly-once payments on Stellar (testnet)

  payonce init [--mode classic|receipt] [--receipt-contract C...] [--rpc-url URL]
               [--store FILE] [--namespace NAME] [--network testnet] [--force]
      Check the RPC server and write payonce.config.json.
  payonce status <key>
      Show one payment from the store. Uses no network and no secret key.
  payonce resume
      Finish every open payment in the store. Needs PAYONCE_SECRET.
  payonce deploy-receipt --network testnet
      Put the receipt contract on testnet and print its ID. Needs PAYONCE_SECRET.
  payonce audit --manifest <file> [--horizon-url URL] [--json]
      Count on Horizon how often each payment in the manifest landed. Uses no store and no secret key.
  payonce check-account <G...> [--network testnet|mainnet] [--from DATE] [--to DATE] [--window MINUTES]
                        [--max-operations N] [--horizon-url URL] [--json]
      List payments of an account that look like one payment made more than once, with the reason. Reads
      Horizon only, on mainnet too; uses no store and no secret key. It cannot know what was intended.
  payonce chaos [--quick] [--network testnet] [--payments N] [--payers N] [--scenarios S1,S5b] [--seed TEXT]
                [--receipt-contract C...] [--rpc-url URL] [--horizon-url URL] [--out FOLDER]
      Pay throwaway testnet accounts under injected faults, with PayOnce and with a deliberately naive
      example (not any named project's code), and count on Horizon. --quick takes a few minutes. Paid
      for by PAYONCE_SECRET if it is set, otherwise by a new account from Friendbot.

The secret key is read only from the PAYONCE_SECRET environment variable, and is never written.`;

export async function run(argv: string[], io: Io): Promise<number> {
  try {
    assertNoSecret(argv);
    const [command, ...rest] = argv;
    if (!command || command === "help" || argv.includes("--help") || argv.includes("-h")) {
      io.out(HELP);
      return command ? 0 : 2;
    }
    switch (command) {
      case "init":
        return await init(rest, io);
      case "status":
        return status(rest, io);
      case "resume":
        return await resume(rest, io);
      case "deploy-receipt":
        return await deploy(rest, io);
      case "audit":
        return await auditCommand(rest, io);
      case "check-account":
        return await checkAccountCommand(rest, io);
      case "chaos":
        return await chaosCommand(rest, io);
      default:
        throw new UsageError(`unknown command "${command}" (see payonce --help)`);
    }
  } catch (e) {
    io.err(plain(`payonce: ${e instanceof Error ? e.message : String(e)}`));
    return e instanceof UsageError ? 2 : 1;
  }
}

// ---------- Commands ----------

async function init(args: string[], io: Io): Promise<number> {
  const { values: v } = parse(args, {
    network: { type: "string", default: "testnet" },
    "rpc-url": { type: "string", default: DEFAULT_RPC_URL },
    mode: { type: "string" },
    "receipt-contract": { type: "string" },
    store: { type: "string", default: "payonce.sqlite" },
    namespace: { type: "string" },
    force: { type: "boolean", default: false },
  });
  const receiptContract = v["receipt-contract"];
  const config = parseConfig({
    network: v.network,
    rpcUrl: v["rpc-url"],
    mode: v.mode ?? (receiptContract ? "receipt" : "classic"),
    ...(receiptContract !== undefined && { receiptContract }),
    store: v.store,
    ...(v.namespace !== undefined && { namespace: v.namespace }),
  });

  // Before writing, so that a config file always means the server was reachable once.
  const server = connect(config.rpcUrl);
  await assertServerIsTestnet(server);
  const { sequence } = await server.getLatestLedger();
  writeConfig(io.cwd, config, v.force === true);
  io.out(`RPC server answers: testnet, ledger ${sequence}`);
  io.out(`wrote payonce.config.json (${config.mode} mode, store ${config.store})`);
  if (config.mode === "receipt" && !receiptContract) {
    io.out('next: run "payonce deploy-receipt --network testnet" and put the contract ID in receiptContract');
  }
  return 0;
}

function status(args: string[], io: Io): number {
  const { positionals } = parse(args, {}, true);
  const [key] = positionals;
  if (key === undefined || positionals.length > 1) throw new UsageError("usage: payonce status <key>");
  // Reading the store signs nothing, so no key is asked for.
  const nobody: Signer = { publicKey: "", sign: () => { throw new Error("status never signs"); } };
  return withEngine(io, nobody, (engine) => {
    const result = engine.status(key);
    if (!result) {
      io.err(`payonce: no payment with key "${key}" in this store`);
      return 1;
    }
    show(result, io);
    return 0;
  });
}

async function resume(args: string[], io: Io): Promise<number> {
  parse(args, {});
  const signer = secretKey(io);
  const config = readConfig(io.cwd);
  await assertServerIsTestnet(connect(config.rpcUrl));
  return withEngine(io, { publicKey: signer.publicKey(), sign: (tx) => (tx.sign(signer), tx) }, async (engine) => {
    const items = await engine.resume();
    if (items.length === 0) io.out("nothing to resume: no open payments");
    for (const { key, result, error } of items) {
      if (result) show(result, io);
      else io.err(`${key}: still open: ${error instanceof Error ? error.message : String(error)}`);
    }
    return items.every((i) => i.result?.state === State.CONFIRMED) ? 0 : 1;
  });
}

async function deploy(args: string[], io: Io): Promise<number> {
  const { values: v } = parse(args, { network: { type: "string" }, "rpc-url": { type: "string", default: DEFAULT_RPC_URL } });
  if (v.network === undefined) throw new UsageError("say which network: payonce deploy-receipt --network testnet");
  assertTestnet(v.network);
  const { rpcUrl } = parseConfig({ network: v.network, rpcUrl: v["rpc-url"], mode: "receipt", store: "-" });
  const signer = secretKey(io);
  const server = connect(rpcUrl);
  await assertServerIsTestnet(server);
  const { contractId, wasmHash, transactions } = await deployReceipt(server, signer, bundledWasm());
  for (const t of transactions) io.out(`${t.step}: ${t.hash}`);
  if (transactions.length === 0) io.out("already deployed by this account; nothing was sent");
  io.out(`wasm hash: ${wasmHash}`);
  io.out(`receipt contract: ${contractId}`);
  return 0;
}

async function auditCommand(args: string[], io: Io): Promise<number> {
  const { values: v } = parse(args, { manifest: { type: "string" }, "horizon-url": { type: "string" }, json: { type: "boolean" } });
  const { runAudit } = await import("./chaos.js");
  return runAudit({ cwd: io.cwd, manifest: v.manifest, horizonUrl: v["horizon-url"], json: v.json }, io.out);
}

async function checkAccountCommand(args: string[], io: Io): Promise<number> {
  const { values: v, positionals } = parse(args, {
    network: { type: "string" },
    from: { type: "string" },
    to: { type: "string" },
    window: { type: "string" },
    "max-operations": { type: "string" },
    "horizon-url": { type: "string" },
    json: { type: "boolean" },
  }, true);
  const [account] = positionals;
  if (account === undefined || positionals.length > 1) throw new UsageError("usage: payonce check-account <G...>");
  const { CheckAccountInput, checkAccount, checkAccountLines } = await import("../check-account.js");
  const number = (text: string | undefined) => (text === undefined ? undefined : text.trim() === "" ? NaN : Number(text));
  try {
    const result = await checkAccount(account, {
      network: v.network as "testnet" | undefined, // checked there
      from: v.from, to: v.to, windowMinutes: number(v.window), maxOperations: number(v["max-operations"]),
      horizonUrl: v["horizon-url"] === undefined ? undefined : checkUrl(v["horizon-url"], "--horizon-url"),
    });
    if (v.json) io.out(JSON.stringify(result, null, 2));
    else checkAccountLines(result).forEach((line) => io.out(plain(line)));
    return 0; // a possible duplicate is a question, not a failure
  } catch (e) {
    throw e instanceof CheckAccountInput ? new UsageError(e.message) : e;
  }
}

async function chaosCommand(args: string[], io: Io): Promise<number> {
  const { values: v } = parse(args, {
    network: { type: "string", default: "testnet" },
    quick: { type: "boolean" },
    payments: { type: "string" },
    payers: { type: "string" },
    scenarios: { type: "string" },
    seed: { type: "string" },
    "receipt-contract": { type: "string" },
    "rpc-url": { type: "string" },
    "horizon-url": { type: "string" },
    out: { type: "string" },
  });
  assertTestnet(v.network);
  const funder = io.env.PAYONCE_SECRET?.trim() ? secretKey(io) : null;
  const { runChaosCommand } = await import("./chaos.js");
  return runChaosCommand(
    { cwd: io.cwd, flags: v, rpcUrl: v["rpc-url"], horizonUrl: v["horizon-url"], receiptContract: v["receipt-contract"], out: v.out, funder, parts: io.chaos },
    io.out,
  );
}

// ---------- Helpers ----------

function parse<T extends NonNullable<ParseArgsConfig["options"]>>(args: string[], options: T, allowPositionals = false) {
  try {
    return parseArgs({ args, options, allowPositionals, strict: true });
  } catch (e) {
    throw new UsageError((e as Error).message);
  }
}

function secretKey(io: Io): Keypair {
  const secret = io.env.PAYONCE_SECRET?.trim();
  if (!secret) throw new UsageError("set PAYONCE_SECRET to the payer's secret key, in the environment only");
  if (!StrKey.isValidEd25519SecretSeed(secret)) throw new UsageError("PAYONCE_SECRET is not a valid Stellar secret key");
  return Keypair.fromSecret(secret);
}

function withEngine<T extends number | Promise<number>>(io: Io, signer: Signer, use: (engine: PayOnce) => T): T {
  const config: Config = readConfig(io.cwd);
  const path = resolve(io.cwd, config.store);
  // Opening a missing file would create an empty store and hide a wrong path.
  if (!existsSync(path)) throw new UsageError(`there is no store at ${config.store}: check "store" in the config`);
  const { mode, receiptContract, namespace, rpcUrl } = config;
  const networkPassphrase = Networks.TESTNET;
  const store = new SqliteStore(path);
  let result: T | undefined;
  try {
    const rpc = new RpcClient({ rpcUrl, networkPassphrase, receiptContract, server: connect(rpcUrl) });
    result = use(createPayOnce({ rpc, networkPassphrase, store, signer, mode, receiptContract, namespace }));
    return result;
  } finally {
    if (result instanceof Promise) void result.then(() => store.close(), () => store.close());
    else store.close();
  }
}

function show({ key, state, evidence, reason }: PayResult, io: Io): void {
  io.out(`${key}: ${state}`);
  if (reason) io.out(`  reason: ${reason}`);
  if (!evidence) return;
  io.out(`  ledger: ${evidence.ledger}`);
  io.out(`  result: ${evidence.resultCode}`);
  if (evidence.txHash) io.out(`  transaction: https://stellar.expert/explorer/testnet/tx/${evidence.txHash}`);
}
