// payonce.config.json: what the CLI needs to know to find an app's payments. Never holds a secret.

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { Networks, StrKey, rpc } from "@stellar/stellar-sdk";
import type { Mode } from "../model.js";

export const CONFIG_FILE = "payonce.config.json";
export const DEFAULT_RPC_URL = "https://soroban-testnet.stellar.org";

export interface Config {
  network: "testnet";
  rpcUrl: string;
  mode: Mode;
  receiptContract?: string;
  /** Path of the SQLite store, relative to the config file's folder. */
  store: string;
  /** Only if the app passes one to createPayOnce. It is part of every payment's key. */
  namespace?: string;
}

/** The user has to change something. Shown without a stack trace; the exit code is 2. */
export class UsageError extends Error {}

const FIELDS = ["network", "rpcUrl", "mode", "receiptContract", "store", "namespace"];

export function assertTestnet(network: unknown): asserts network is "testnet" {
  if (network === "testnet") return;
  if (["mainnet", "public", "pubnet"].includes(String(network).toLowerCase())) {
    throw new UsageError("mainnet is refused: this version of the CLI only works on testnet");
  }
  throw new UsageError('network must be "testnet"');
}

/** Throws if any text is, or contains, a Stellar secret key. Never repeats it. */
export function assertNoSecret(texts: string[]): void {
  // Looks from every S, so that a key right after another S is found too.
  const seeds = texts.flatMap((t) => [...t.matchAll(/(?=(S[A-Z2-7]{55}))/g)].map((m) => m[1] as string));
  if (seeds.some((s) => StrKey.isValidEd25519SecretSeed(s))) {
    throw new UsageError("a secret key was given as an argument or in the config. Remove it: the key belongs only in PAYONCE_SECRET");
  }
}

/** Check a config from anywhere. Unknown fields are refused, since a typo would be ignored in silence. */
export function parseConfig(value: unknown): Config {
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw new UsageError("the config must be a JSON object");
  assertNoSecret([JSON.stringify(value)]);
  const c = value as Record<string, unknown>;
  const unknown = Object.keys(c).find((k) => !FIELDS.includes(k));
  if (unknown) throw new UsageError(`unknown config field "${unknown}"`);

  assertTestnet(c.network);
  if (typeof c.rpcUrl !== "string" || !isAllowedUrl(c.rpcUrl)) {
    throw new UsageError("rpcUrl must be an https:// address without a user name or password (http:// only for this machine)");
  }
  if (c.mode !== "classic" && c.mode !== "receipt") throw new UsageError('mode must be "classic" or "receipt"');
  if (c.receiptContract !== undefined && !StrKey.isValidContract(c.receiptContract as string)) {
    throw new UsageError("receiptContract must be a contract address (C...)");
  }
  if (typeof c.store !== "string" || !c.store) throw new UsageError("store must be the path of the SQLite file");
  if (c.namespace !== undefined && (typeof c.namespace !== "string" || !c.namespace)) throw new UsageError("namespace must be a non-empty string");
  return c as unknown as Config;
}

function isAllowedUrl(text: string): boolean {
  if (!URL.canParse(text)) return false;
  const url = new URL(text);
  return !url.username && !url.password && (url.protocol === "https:" || isLocalHttp(url));
}

const isLocalHttp = (url: URL) => url.protocol === "http:" && ["127.0.0.1", "localhost"].includes(url.hostname);

/** The URL again, or a UsageError that names the flag. */
export function checkUrl(url: string, flag: string): string {
  if (!isAllowedUrl(url)) throw new UsageError(`${flag} must be an https:// address without a user name or password (http:// only for this machine)`);
  return url.replace(/\/+$/, "");
}

/** Text from a server or a file, without the control characters that could rewrite a terminal. */
export function plain(text: string): string {
  // eslint-disable-next-line no-control-regex -- they are what this removes
  return text.replace(/[\u0000-\u0009\u000b-\u001f\u007f-\u009f]/g, "?");
}

export function readConfig(cwd: string): Config {
  const path = resolve(cwd, CONFIG_FILE);
  if (!existsSync(path)) throw new UsageError(`no ${CONFIG_FILE} here: run "payonce init" first`);
  let value: unknown;
  try {
    value = JSON.parse(readFileSync(path, "utf8"));
  } catch {
    throw new UsageError(`${CONFIG_FILE} is not valid JSON`);
  }
  return parseConfig(value);
}

export function writeConfig(cwd: string, config: Config, force: boolean): void {
  try {
    writeFileSync(resolve(cwd, CONFIG_FILE), `${JSON.stringify(config, null, 2)}\n`, { flag: force ? "w" : "wx" });
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "EEXIST") throw new UsageError(`${CONFIG_FILE} already exists: use --force to replace it`);
    throw e;
  }
}

export function connect(rpcUrl: string): rpc.Server {
  return new rpc.Server(rpcUrl, { timeout: 30_000, allowHttp: isLocalHttp(new URL(rpcUrl)) });
}

/** The server decides which network a transaction reaches, so ask it before anything is signed. */
export async function assertServerIsTestnet(server: Pick<rpc.Server, "getNetwork">): Promise<void> {
  const { passphrase } = await server.getNetwork();
  if (passphrase === Networks.PUBLIC) assertTestnet("mainnet");
  if (passphrase !== Networks.TESTNET) throw new UsageError("the RPC server is not on testnet");
}
