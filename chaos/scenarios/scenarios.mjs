// What each chaos scenario does to the senders. Data only; chaos/run.mjs carries it out.

import { generator } from "../proxy/proxy.mjs";

/**
 * @typedef {object} Scenario
 * @property {string} title
 * @property {string[]} senders Run in this order.
 * @property {(timing: { timeoutMs: number }) => object} rules Fault proxy rules.
 * @property {number} [crashes] How often the worker process is killed.
 * @property {"shared" | "separate"} [twoWorkers] Two processes pay the same list at the same time, with
 *   one store or with a store each.
 * @property {number} [ledgerWindow] Ledgers a PayOnce transaction stays valid. Short where one worker often
 *   has to wait for its transaction to expire, because the other used the same sequence number.
 * @property {string[]} [unsafe] PayOnce modes that give no protection here. Reported, not counted.
 */

/** @type {Record<string, Scenario>} */
export const SCENARIOS = {
  S1: {
    title: "30% of all replies are lost",
    senders: ["naive", "classic", "receipt"],
    rules: () => ({ "*": { dropReply: 30 } }),
  },
  S2: {
    title: "20% of calls get a 503; 30% of accepted sends are reported as TRY_AGAIN_LATER or ERROR",
    senders: ["naive", "classic", "receipt"],
    rules: () => ({
      "*": { http5xx: 20 },
      sendTransaction: { http5xx: 20, rewriteSendStatus: { PENDING: ["TRY_AGAIN_LATER", "ERROR"], DUPLICATE: ["TRY_AGAIN_LATER", "ERROR"] }, rewritePercent: 30 },
    }),
  },
  S3: {
    title: "slow RPC: every call waits a random time, up to just past the client's timeout",
    senders: ["naive", "classic", "receipt"],
    rules: ({ timeoutMs }) => ({ "*": { delayMs: [0, Math.round(timeoutMs * 1.125)] } }),
  },
  S4: {
    title: "the worker process is killed three times mid-batch and started again",
    senders: ["naive", "classic", "receipt"],
    rules: () => ({}),
    crashes: 3,
  },
  S5a: {
    title: "two workers, one shared store, classic mode",
    senders: ["naive", "classic"],
    rules: () => ({}),
    twoWorkers: "shared",
  },
  S5b: {
    title: "two workers with separate stores, receipt mode",
    senders: ["naive", "receipt"],
    rules: () => ({}),
    twoWorkers: "separate",
    ledgerWindow: 8,
  },
  S5c: {
    title: "two workers with separate stores, classic mode (documented limit: not protected)",
    senders: ["naive", "classic"],
    rules: () => ({}),
    twoWorkers: "separate",
    ledgerWindow: 8,
    unsafe: ["classic"],
  },
};

/**
 * After which transactions to kill the worker: one point in each equal part of the batch, by the seed.
 * Counted in different transactions sent, so that every sender is killed equally far into its work.
 */
export function killPoints(seed, crashes, payments) {
  const random = generator(`${seed}:kills`);
  const part = payments / crashes;
  const points = Array.from({ length: crashes }, (_, i) => Math.max(1, Math.ceil(part * (i + random()))));
  return [...new Set(points)];
}
