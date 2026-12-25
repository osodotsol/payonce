// Who may start a live run, and when. The counts are in Redis, because a serverless function shares no memory
// with the next one. If Redis does not answer, nothing runs.
//
// The lock comes first. Only its holder reads and raises the counters, so two requests can never both take the
// last place. It outlives the longest possible request, so it cannot run out under a run that is still going.

import { createHmac, randomUUID } from "node:crypto";
import type { Limits } from "./config";

export type Blocked = "busy" | "visitor-limit" | "daily-limit";
/** Longer than `maxDuration` of the route (300 s). */
export const LOCK_SECONDS = 330;
const HOUR = 3600;
const LOCK = "lab:lock";

/** Redis over HTTP, the way Upstash offers it: one command per request. */
export class Redis {
  constructor(private readonly url: string, private readonly token: string) {}

  async command<T>(...parts: (string | number)[]): Promise<T> {
    const res = await fetch(this.url, {
      method: "POST",
      headers: { authorization: `Bearer ${this.token}`, "content-type": "application/json" },
      body: JSON.stringify(parts.map(String)),
      cache: "no-store",
      signal: AbortSignal.timeout(5000),
    });
    const body = (await res.json()) as { result?: T; error?: string };
    // Without the server's text: it may repeat what was sent.
    if (!res.ok || body.error !== undefined) throw new Error(`the counter store refused ${parts[0]} (HTTP ${res.status})`);
    return body.result as T;
  }
}

/** What an address counts as. IPv6 visitors get a whole /64 network each, so that is what is counted. */
export function visitorOf(ip: string): string {
  if (!ip.includes(":")) return ip;
  const [head = "", tail] = ip.toLowerCase().split("%")[0]!.split("::");
  const left = head.split(":").filter(Boolean);
  const right = tail?.split(":").filter(Boolean) ?? [];
  const full = tail === undefined ? left : [...left, ...Array<string>(Math.max(0, 8 - left.length - right.length)).fill("0"), ...right];
  return full.slice(0, 4).map((part) => part.replace(/^0+(?=.)/, "")).join(":");
}

export interface Permit { runNumber: number; release: () => Promise<void> }

export class Gate {
  constructor(private readonly redis: Redis, private readonly limits: Limits, private readonly salt: string, private readonly now: () => Date = () => new Date()) {}

  /** The payers are free, or somebody else is using them. */
  async lock(): Promise<(() => Promise<void>) | null> {
    const token = randomUUID();
    if ((await this.redis.command<string | null>("SET", LOCK, token, "NX", "EX", LOCK_SECONDS)) !== "OK") return null;
    return async () => {
      if ((await this.redis.command<string | null>("GET", LOCK)) === token) await this.redis.command("DEL", LOCK);
    };
  }

  /**
   * Count a run at its worst case, or say why it may not start. Call it only while holding the lock. What is
   * counted is not given back, even if the run costs less or fails.
   */
  async reserve(ip: string, payments: number, stroops: bigint): Promise<Blocked | number> {
    const day = this.now().toISOString().slice(0, 10);
    // An address is personal data: only a keyed hash of it is kept, for an hour.
    const visitor = `lab:ip:${createHmac("sha256", this.salt).update(visitorOf(ip)).digest("hex").slice(0, 32)}`;
    const [paid, spent] = [`lab:payments:${day}`, `lab:stroops:${day}`];
    const read = async (key: string) => BigInt((await this.redis.command<string | null>("GET", key)) ?? 0);

    if ((await read(visitor)) >= BigInt(this.limits.runsPerIpPerHour)) return "visitor-limit";
    if ((await read(paid)) + BigInt(payments) > BigInt(this.limits.paymentsPerDay)) return "daily-limit";
    if ((await read(spent)) + stroops > BigInt(this.limits.xlmPerDay) * 10_000_000n) return "daily-limit";

    for (const [key, by, seconds] of [[visitor, 1n, HOUR], [paid, BigInt(payments), 48 * HOUR], [spent, stroops, 48 * HOUR]] as const) {
      await this.redis.command("SET", key, 0, "NX", "EX", seconds); // so that a counter never exists without an end
      await this.redis.command("INCRBY", key, by.toString());
    }
    return Number(await this.redis.command<number>("INCRBY", "lab:runs", 1));
  }
}
