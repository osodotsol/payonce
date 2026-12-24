// Random faults, crashes, stalls and racing workers. The rules must hold for every schedule.
// Replay one failure with: $env:FUZZ_SEED = "<mode>:<seed>"; npm test -- fuzz

import { describe, expect, it } from "vitest";
import type { PayOnce, Payment } from "../src/engine.js";
import { State, isFinal, type Mode } from "../src/model.js";
import type { Store } from "../src/store.js";
import type { Fault } from "./support/fake-rpc.js";
import { tokenContract } from "../src/tx.js";
import { PAYEE, Proc, World, payment } from "./support/world.js";

const RUNS = Number(process.env.FUZZ_RUNS ?? 200);
const FIRST_SEED = Number(process.env.FUZZ_FROM ?? 1);
const PAYMENTS = 3;

/** mulberry32: small, seeded, good enough to vary schedules. */
function random(seed: number): () => number {
  let a = seed * 0x9e3779b1;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
}

const stats = { faults: 0, crashes: 0, attempts: 0, confirmed: 0, attention: 0 };
/** Payments stopped because the key was already paid in another token (F-24). */
let wrongToken = 0;

async function run(mode: Mode, seed: number): Promise<void> {
  const rand = random(seed + (mode === "receipt" ? 1_000_000 : 0));
  const chance = (p: number) => rand() < p;
  const pick = <T>(xs: readonly T[]): T => xs[Math.floor(rand() * xs.length)] as T;

  // A short history makes some lookups prove nothing (F13).
  const w = new World(mode, chance(0.25) ? "SqliteStore" : "MemoryStore", chance(0.2) ? { retention: pick([8, 15, 30]) } : {});
  const faultRate = pick([0.05, 0.2, 0.5]);
  const congestion = pick([0, 0.3, 0.8]);
  let calm = false;

  w.rpc.chaos = (method): Fault | null => {
    if (calm) return null;
    if (chance(0.1)) w.rpc.lookupLag = pick([0, 0, 1, 3]);
    if (chance(0.02)) w.now += 150_000; // a stall longer than a lock lasts
    if (!chance(faultRate)) return null;
    stats.faults++;
    const delivered = chance(0.5);
    if (method === "send" && chance(0.5)) {
      return { kind: "reply", delivered, status: pick(["PENDING", "DUPLICATE", "TRY_AGAIN_LATER", "ERROR"] as const), resultCode: pick(["txBadSeq", "txInsufficientBalance", "txTooLate"]) };
    }
    return { kind: pick(["timeout", "http5xx"] as const), delivered };
  };
  w.rpc.landsNow = () => {
    if (calm) return true;
    if (chance(congestion)) return false;
    if (chance(0.08)) w.rpc.failNextLanding(pick(["txBadSeq", "txInternalError", mode === "classic" ? "paymentNoTrust" : "invokeHostFunctionTrapped"]));
    return true;
  };

  const over = { ledgerWindow: pick([3, 6, 20]), lockTtlMs: 60_000, maxRpcFailures: 200, maxAttempts: 50 };
  // Classic workers share a store (one machine). Receipt-mode servers may each have their own.
  const stores: Store[] = mode === "receipt" && chance(0.6) ? [w.store, w.newStore()] : [w.store, w.store];
  const payments: Payment[] = Array.from({ length: PAYMENTS }, (_, i) => payment({ key: `k${i}`, amount: String(i + 1) }));
  // Sometimes the second server wrongly asks for k0 in another asset (F-24). Chosen from the seed,
  // not from rand(), so that older seeds still replay the same schedule.
  const split = stores[0] !== stores[1] && seed % 4 === 1;
  const paymentsOf = (store: Store): Payment[] =>
    split && store === stores[1] ? payments.map((p, i) => (i === 0 ? { ...p, asset: `USDC:${PAYEE}` } : p)) : payments;

  const start = (store: Store): [PayOnce, Proc] => {
    const proc = new Proc();
    if (!calm && chance(0.7)) proc.killAtCall = 1 + Math.floor(rand() * 250);
    return [w.start(proc, { ...over, store }), proc];
  };

  /** One server: the app sends its batch, and restarts with resume() whenever it is killed. */
  const server = async (store: Store) => {
    for (let restarts = 0; ; restarts++) {
      if (restarts >= 4) calm = true; // let every run end
      const [engine, proc] = start(store);
      try {
        await engine.resume();
        await engine.payBatch(paymentsOf(store), { concurrency: pick([1, 2, 4]) });
      } catch (e) {
        if (!proc.dead) throw e;
      }
      if (!proc.dead) return;
      stats.crashes++;
    }
  };
  await Promise.all(stores.map(server));

  calm = true;
  for (const store of stores) {
    const items = await w.start(undefined, { ...over, store }).resume();
    expect(items.filter((i) => i.error)).toEqual([]);
  }
  w.rpc.advance(50); // anything still on its way lands now, or never

  for (const p of payments) {
    const paid = w.paid(p.key);
    expect(paid, `${p.key} landed ${paid} times`).toBeLessThanOrEqual(1);
    for (const store of new Set(stores)) {
      const result = w.start(undefined, { ...over, store }).status(p.key);
      if (!result) throw new Error(`${p.key} was never saved`);
      expect(isFinal(result.state), `${p.key} is ${result.state} after resume()`).toBe(true);
      expect(result.evidence, `${p.key} has no evidence`).not.toBeNull();
      if (result.state === State.CONFIRMED) {
        stats.confirmed++;
        expect(paid, `${p.key} is CONFIRMED but landed ${paid} times`).toBe(1);
        if (mode === "receipt") {
          const asset = store.get(w.keyOf(p.key))?.asset as string;
          expect(result.evidence?.receipt?.token, `${p.key} is CONFIRMED in the wrong token`).toBe(tokenContract(asset, w.passphrase));
        }
      } else {
        stats.attention++;
        // A stop may sit beside a payment only if it says it cannot know, or if a server with
        // its own store paid after this one had stopped.
        const receipt = mode === "receipt" ? await w.rpc.readReceipt(w.payer, w.keyOf(p.key)) : null;
        const paidLater = new Set(stores).size > 1 && receipt && receipt.ledger > (result.evidence?.ledger ?? 0);
        const mismatch = split && p.key === "k0" && result.evidence?.resultCode === "receiptMismatch";
        if (mismatch) wrongToken++;
        if (result.evidence?.resultCode !== "outsideHistory" && !paidLater && !mismatch) {
          expect(paid, `${p.key} was paid but needs attention`).toBe(0);
        }
      }
      stats.attempts += store.attemptsOf(w.keyOf(p.key)).length;
    }
  }
}

describe("invariant fuzz", () => {
  const replay = process.env.FUZZ_SEED?.split(":");
  for (const mode of ["classic", "receipt"] as const) {
    if (replay && replay[0] !== mode) continue;
    it(`${mode}: every key lands at most once and every intent is final, ${RUNS} seeded runs`, async () => {
      Object.assign(stats, { faults: 0, crashes: 0, attempts: 0, confirmed: 0, attention: 0 });
      wrongToken = 0;
      const seeds = replay ? [Number(replay[1])] : Array.from({ length: RUNS }, (_, i) => FIRST_SEED + i);
      const failures: string[] = [];
      for (const seed of seeds) {
        try {
          await run(mode, seed);
        } catch (e) {
          failures.push(`FUZZ_SEED=${mode}:${seed}  ${(e as Error).message.split("\n")[0]}`);
        }
      }
      console.log(`fuzz ${mode}: ${seeds.length} runs`, JSON.stringify({ ...stats, wrongToken }));
      expect(failures, failures.join("\n")).toEqual([]);
      // Guard against a harness that quietly stops testing anything.
      if (seeds.length >= 100) for (const count of Object.values(stats)) expect(count).toBeGreaterThan(10);
      if (seeds.length >= 100 && mode === "receipt") expect(wrongToken).toBeGreaterThan(10);
    }, 120_000);
  }
});
