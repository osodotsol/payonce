// The two recorders: the hosted Lab's run (scripts/live/lab-hosted.mjs), and the output of our own checks.

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Keypair } from "@stellar/stellar-sdk";
import { describe, expect, it } from "vitest";
import { paymentRecord } from "./support/pretend-horizon.js";

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- plain JavaScript modules
const load = (path: string): Promise<any> => import(/* @vite-ignore */ new URL(`../../../scripts/${path}`, import.meta.url).href);

describe("a run of the hosted Lab", () => {
  const payers = { naive: Keypair.random().publicKey(), payonce: Keypair.random().publicKey() };
  const people = Array.from({ length: 5 }, () => Keypair.random().publicKey());
  const amount = "0.1000007";
  /** The Lab's answer and what Horizon holds. The naive sender paid the first person `naiveTimes` times. */
  function lab(naiveTimes = 2) {
    const ledger = new Map<string, ReturnType<typeof paymentRecord>>();
    const pay = (from: string, to: string) => {
      const o = paymentRecord(from, { to, amount, at: "2026-12-26T14:00:00Z" });
      ledger.set(o.transaction_hash as string, o);
      return o.transaction_hash as string;
    };
    const recipients = people.map((recipient, i) => ({ recipient, naive: Array.from({ length: i ? 1 : naiveTimes }, () => pay(payers.naive, recipient)), payonce: [pay(payers.payonce, recipient)] }));
    const senders = { naive: { expected: 5, paidOnce: naiveTimes > 1 ? 4 : 5, paidMoreThanOnce: naiveTimes > 1 ? 1 : 0, missing: 0 }, payonce: { expected: 5, paidOnce: 5, paidMoreThanOnce: 0, missing: 0 } };
    const events = [
      { type: "start", runId: "lab-1", startedAt: "2026-12-26T14:00:00Z", amount, recipients: people, payers, receiptContract: "C", lostReplies: 50 },
      { type: "count", ledger: 7, outOfTime: false, senders, recipients, failed: [] },
      { type: "end" },
    ];
    const get = async (url: string) => {
      const found = ledger.get(url.split("/transactions/")[1]?.split("/")[0] as string);
      return found ? { _embedded: { records: [found] } } : null;
    };
    return { events, ledger, get };
  }
  const failed = (data: { checks: { ok: boolean; label: string }[] }) => data.checks.filter((c) => !c.ok).map((c) => c.label);

  it.each([[2], [1]])("passes when PayOnce paid everybody once, and the naive sender paid one person %i time(s)", async (times) => {
    const { judge } = await load("live/lab-hosted.mjs");
    const { events, get } = lab(times);
    const data = await judge(events, { get });
    expect(failed(data)).toEqual([]);
    expect([data.transactions.length, data.horizonReads.length]).toEqual([9 + times, 9 + times]);
  });

  it("fails if PayOnce missed or repeated a payment, if the run did not end, or if Horizon shows something else", async () => {
    const { judge } = await load("live/lab-hosted.mjs");
    const run = async (change: (l: ReturnType<typeof lab>) => void) => {
      const l = lab();
      change(l);
      return failed(await judge(l.events, { get: l.get }));
    };
    const count = (l: ReturnType<typeof lab>) => l.events.find((e) => e.type === "count") as unknown as { outOfTime: boolean; senders: { payonce: { paidOnce: number; paidMoreThanOnce: number } }; recipients: { payonce: string[] }[] };
    expect(await run((l) => void Object.assign(count(l).senders.payonce, { paidOnce: 4, paidMoreThanOnce: 1 }))).toEqual([expect.stringMatching(/^PayOnce:/), expect.stringContaining("own count")]);
    expect(await run((l) => void l.events.pop())).toEqual([expect.stringContaining("came to its end")]);
    expect(await run((l) => void (count(l).outOfTime = true))).toEqual([expect.stringContaining("came to its end")]);
    expect(await run((l) => void l.ledger.delete(count(l).recipients[0]?.payonce[0] as string))).toEqual([expect.stringContaining("Horizon shows")]);
    expect(await run((l) => void Object.assign(l.ledger.get(count(l).recipients[0]?.payonce[0] as string) as object, { to: people[1] }))).toEqual([expect.stringContaining("Horizon shows")]);
    expect(await run((l) => void l.events.splice(1))).toEqual([expect.stringContaining("came to its end")]);
  });

  it("leaves out a last line that was cut off, and nothing else", async () => {
    const { readEvents } = await load("live/lab-hosted.mjs");
    expect(readEvents('{"type":"start"}\n{"type":"cou')).toEqual([{ type: "start" }]);
    expect(() => readEvents('{"type":"sta\n{"type":"end"}')).toThrow();
  });
});

describe("the output of a check", () => {
  it("is searched for secrets of every kind we know, without repeating them", async () => {
    const { secretsIn } = await load("record-run.mjs");
    const value = "x9".repeat(12);
    for (const text of [`key ${Keypair.random().secret()}`, `it said ${value}`, "-----BEGIN " + "PRIVATE KEY-----", `UPSTASH_TOKEN=${"a1".repeat(12)}`, `authorization: Bearer ${"a1".repeat(12)}`, `ghp_${"a".repeat(36)}`]) {
      const kinds = secretsIn(text, { MY_TOKEN: value }) as string[];
      expect(kinds.length, text.slice(0, 12)).toBeGreaterThan(0);
      expect(kinds.join()).not.toContain(value);
    }
    expect(secretsIn(`Tests 740 passed; ${Keypair.random().publicKey()} ${"ab".repeat(32)} tokens: 12`, { MY_TOKEN: value, HOME: "Tests" })).toEqual([]);
  });

  it("is kept whole behind a header that the index can read", async () => {
    const { runText } = await load("record-run.mjs");
    const text = runText({ command: "npm run test", startedAt: "2026-12-26T15:00:00.000Z", seconds: 3, exitCode: 1, commit: "abcdef1234", changed: true, output: "\u001b[32mok\u001b[39m one\r\nfailed two\r\n" });
    expect(text).toMatch(/exit code: 1\n[\s\S]*not committed[\s\S]*\nok one\nfailed two\n$/);
    const dir = mkdtempSync(join(tmpdir(), "payonce-runs-"));
    try {
      mkdirSync(join(dir, "runs"));
      writeFileSync(join(dir, "runs", "2026-12-26T15-00-00-000Z-test.txt"), text);
      const { buildIndex } = await load("evidence-index.mjs");
      expect(buildIndex(dir)).toContain("| Exit code 1 · 2026-12-26T15:00:00.000Z · full output of a check on commit abcdef1 | `npm run test` |");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
