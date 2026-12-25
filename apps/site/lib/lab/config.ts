// The Lab's settings, from the server's environment. Anything missing or wrong turns live runs off: the page
// then shows a recorded run. Error texts name variables, never values.

import { Keypair, Networks, StrKey } from "@stellar/stellar-sdk";

/** The only network the Lab knows. There is no setting for another one. */
export const TESTNET = Networks.TESTNET;

/** One run: the same recipients for both senders. The naive sender may send each payment three times. */
export const RECIPIENTS = 5;
export const NAIVE_TRIES = 3;
export const BASE_STROOPS = 1_000_000n; // 0.1 XLM
export const MAX_PAYMENTS_PER_RUN = RECIPIENTS * (NAIVE_TRIES + 1);
/** What one run may cost at most: every possible payment, and room for the network fees. */
export const MAX_STROOPS_PER_RUN = BigInt(MAX_PAYMENTS_PER_RUN) * (BASE_STROOPS + 10_000n) + 2_000_000n;

export interface Limits { runsPerIpPerHour: number; paymentsPerDay: number; xlmPerDay: number }
export const DEFAULTS: Limits = { runsPerIpPerHour: 3, paymentsPerDay: 300, xlmPerDay: 100 };
/** The environment can lower the defaults or raise them up to here, never further. */
export const CEILINGS: Limits = { runsPerIpPerHour: 10, paymentsPerDay: 1000, xlmPerDay: 500 };
const LIMIT_NAMES: Record<keyof Limits, string> = { runsPerIpPerHour: "LAB_RUNS_PER_IP_HOUR", paymentsPerDay: "LAB_PAYMENTS_PER_DAY", xlmPerDay: "LAB_XLM_PER_DAY" };

export interface LabConfig {
  naive: Keypair;
  payonce: Keypair;
  receiptContract: string;
  redis: { url: string; token: string };
  limits: Limits;
}

/** Thrown for any setting that names another network. The Lab does nothing at all then. */
export class NetworkRefused extends Error {
  constructor(where: string) {
    super(`refused: ${where} is not Stellar testnet`);
    this.name = "NetworkRefused";
  }
}

export class LabOff extends Error {
  override name = "LabOff";
}

type Env = Record<string, string | undefined>;

export function readConfig(env: Env): LabConfig {
  for (const name of ["NETWORK_PASSPHRASE", "LAB_NETWORK_PASSPHRASE"]) {
    if (env[name] && env[name] !== TESTNET) throw new NetworkRefused(name);
  }
  const need = (name: string) => {
    const value = env[name]?.trim();
    if (!value) throw new LabOff(`${name} is not set`);
    return value;
  };
  const key = (name: string) => {
    const secret = need(name);
    if (!StrKey.isValidEd25519SecretSeed(secret)) throw new LabOff(`${name} is not a valid secret key`);
    return Keypair.fromSecret(secret);
  };
  const naive = key("LAB_NAIVE_SECRET");
  const payonce = key("LAB_PAYONCE_SECRET");
  // One account can only send one transaction at a time, and the audit tells the senders apart by account.
  if (naive.publicKey() === payonce.publicKey()) throw new LabOff("LAB_NAIVE_SECRET and LAB_PAYONCE_SECRET must be two accounts");
  const receiptContract = need("LAB_RECEIPT_CONTRACT");
  if (!StrKey.isValidContract(receiptContract)) throw new LabOff("LAB_RECEIPT_CONTRACT is not a contract address");
  const url = need("UPSTASH_REDIS_REST_URL");
  if (!/^(https:\/\/|http:\/\/127\.0\.0\.1:)/.test(url)) throw new LabOff("UPSTASH_REDIS_REST_URL must start with https://");
  return { naive, payonce, receiptContract, redis: { url, token: need("UPSTASH_REDIS_REST_TOKEN") }, limits: readLimits(env) };
}

export function readLimits(env: Env): Limits {
  const limit = (name: keyof Limits) => {
    const text = env[LIMIT_NAMES[name]]?.trim();
    if (!text) return DEFAULTS[name];
    if (!/^\d{1,6}$/.test(text)) throw new LabOff(`${LIMIT_NAMES[name]} must be a whole number`);
    return Math.min(Number(text), CEILINGS[name]);
  };
  return { runsPerIpPerHour: limit("runsPerIpPerHour"), paymentsPerDay: limit("paymentsPerDay"), xlmPerDay: limit("xlmPerDay") };
}
