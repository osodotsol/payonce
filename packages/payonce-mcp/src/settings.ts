// The settings of the program, from the environment only.

import { Keypair, StrKey } from "@stellar/stellar-sdk";

/** The operator has to change something. Its text never holds a value that was given. */
export class Stop extends Error {}
export function stop(why: string): never {
  throw new Stop(why);
}

/** Reads the settings, and takes the key out of `env`. */
export function settings(env: NodeJS.ProcessEnv) {
  const text = (name: string) => env[name]?.trim() || undefined;
  const need = (name: string) => text(name) ?? stop(`set ${name} (see --help)`);
  const network = text("PAYONCE_NETWORK") ?? "testnet";
  if (network !== "testnet") stop("only testnet is accepted: this server refuses mainnet");
  const secret = need("PAYONCE_SECRET");
  if (!StrKey.isValidEd25519SecretSeed(secret)) stop("PAYONCE_SECRET is not a valid Stellar secret key");
  delete env.PAYONCE_SECRET; // nothing this process starts or prints can inherit it
  let cap: unknown;
  try {
    cap = JSON.parse(need("PAYONCE_SPEND_CAP"));
  } catch {
    stop('PAYONCE_SPEND_CAP must be JSON such as {"native":"5"}');
  }
  if (typeof cap !== "object" || cap === null || Array.isArray(cap) || Object.values(cap).some((v) => typeof v !== "string")) stop('PAYONCE_SPEND_CAP must be JSON such as {"native":"5"}, with the amounts as text');
  const approval = text("PAYONCE_APPROVAL") ?? "ask";
  if (approval !== "ask" && approval !== "within-cap") stop('PAYONCE_APPROVAL must be "ask" or "within-cap"');
  const receiptContract = text("PAYONCE_RECEIPT_CONTRACT");
  if (receiptContract && !StrKey.isValidContract(receiptContract)) stop("PAYONCE_RECEIPT_CONTRACT must be a contract address (C...)");
  const url = (name: string, standard: string) => {
    const value = text(name) ?? standard;
    const local = /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?(\/|$)/.test(value);
    if (!URL.canParse(value) || !(value.startsWith("https://") || local) || new URL(value).username) stop(`${name} must be an https:// address (http:// only for this machine)`);
    return value.replace(/\/+$/, "");
  };
  return {
    keypair: Keypair.fromSecret(secret), runId: need("PAYONCE_RUN_ID"), cap: cap as Record<string, string>, approval, receiptContract,
    storePath: text("PAYONCE_STORE") ?? "payonce-mcp.sqlite",
    rpcUrl: url("PAYONCE_RPC_URL", "https://soroban-testnet.stellar.org"), horizonUrl: url("PAYONCE_HORIZON_URL", "https://horizon-testnet.stellar.org"),
  };
}
