// scripts/live/mainnet-scan.mjs on a made-up mainnet: the sample, the groups, and that nobody is named.

import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Keypair } from "@stellar/stellar-sdk";
import { describe, expect, it } from "vitest";

const SCRIPT = new URL("../../../scripts/live/mainnet-scan.mjs", import.meta.url);
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- a plain JavaScript module
const load = (): Promise<any> => import(/* @vite-ignore */ SCRIPT.href);

describe("the mainnet scan", () => {
  it("samples only accounts with enough payments in the range, and puts each into one group", async () => {
    const { scan, pretendMainnet, checksOf } = await load();
    const { get, method, accounts } = pretendMainnet();
    const { totals, raw } = await scan({ get, method });
    expect(totals).toMatchObject({ accountsThatPaid: 4, candidates: 3, sampled: 3, scanned: 3, notRead: 0, withStrong: 1, onlyWeak: 1, none: 1, strongByReason: { withinTheWindow: 1, sameMemo: 0, sameReceiptKey: 0 }, historyCutOff: 0 });
    expect(checksOf(totals).every((c: { ok: boolean }) => c.ok)).toBe(true);
    const of = (account: string) => raw.find((r: { account: string }) => r.account === account);
    expect(of(accounts.strong).summary).toMatchObject({ strong: 1, weak: 0 });
    expect(of(accounts.weak).summary).toMatchObject({ strong: 0, weak: 1 });
    expect(of(accounts.none).summary).toMatchObject({ strong: 0, weak: 0 });
    expect(of(accounts.rare)).toBeUndefined();
  });

  it("gives totals that name nobody", async () => {
    const { scan, pretendMainnet, namesSomebody } = await load();
    const { get, method } = pretendMainnet();
    const said: string[] = [];
    const { totals, raw } = await scan({ get, method, say: (l: string) => said.push(l) });
    expect(namesSomebody(JSON.stringify(totals) + said.join("\n"))).toBe(false);
    expect(namesSomebody(JSON.stringify(raw))).toBe(true); // which is why it stays out of the repo
  });

  it("does not pass when an account could not be read", async () => {
    const { scan, pretendMainnet, checksOf } = await load();
    const { get, method, accounts } = pretendMainnet();
    const { totals } = await scan({ method, get: async (url: string) => { if (url.includes(accounts.none)) throw new Error("Horizon answered 503"); return get(url); } });
    expect(totals).toMatchObject({ sampled: 3, scanned: 2, notRead: 1, none: 0 });
    expect(checksOf(totals).filter((c: { ok: boolean }) => !c.ok).map((c: { label: string }) => c.label.slice(0, 2))).toEqual(["S2"]);
  });

  it("stops when Horizon is on another network, or ends before the range does", async () => {
    const { scan, pretendMainnet } = await load();
    const { get, method } = pretendMainnet();
    await expect(scan({ method, get: async (url: string) => (new URL(url).pathname === "/" ? { network_passphrase: "Test SDF Network ; September 2015" } : get(url)) })).rejects.toThrow("not on mainnet");
    await expect(scan({ get, method: { ...method, lastLedger: method.lastLedger + 50 } })).rejects.toThrow("before the end of the range");
  });

  it("says when an account's history was cut off, and reads nothing after the range", async () => {
    const { scan, pretendMainnet } = await load();
    const { get, method } = pretendMainnet();
    const { totals } = await scan({ get, method: { ...method, maxOperations: 10 } });
    expect(totals.historyCutOff).toBe(3);
    expect(totals.operationsRead).toBe(30);
  });

  it("the sample does not depend on the order in which accounts are found", async () => {
    const { sampleOf } = await load();
    const accounts = Array.from({ length: 30 }, () => Keypair.random().publicKey());
    const pick = (list: string[]) => sampleOf(list, { seed: "s", sampleSize: 10 });
    expect(pick([...accounts].reverse())).toEqual(pick(accounts));
    expect(pick(accounts)).toHaveLength(10);
  });

  it("uses the method that the pass rules and verify fix", async () => {
    const { METHOD } = await load();
    expect(METHOD).toMatchObject({ firstLedger: 66233543, lastLedger: 66234262, minPayments: 20, sampleSize: 100, seed: "payonce-mainnet-scan-1", historyHours: 24, maxOperations: 2000, windowMinutes: 10 });
  });

  it("refuses to write the raw list inside the repo", async () => {
    const { outsideRepo } = await load();
    const repo = mkdtempSync(join(tmpdir(), "payonce-scan-test-"));
    try {
      for (const inside of [repo, join(repo, "evidence"), join(repo, "a", "..", "b")]) expect(() => outsideRepo(inside, repo)).toThrow("must not be written inside this repo");
      expect(outsideRepo(join(repo, "..", "elsewhere"), repo)).toBe(join(repo, "..", "elsewhere"));
    } finally {
      rmSync(repo, { recursive: true, force: true });
    }
  });

  it("has a dry run that needs no network and writes nothing", () => {
    const { status, stdout } = spawnSync(process.execPath, [fileURLToPath(SCRIPT), "--dry-run"], { encoding: "utf8" });
    expect(status).toBe(0);
    expect(stdout).toMatch(/PASS mainnet-scan, DRY RUN: this says nothing about mainnet, and no report was written/);
    expect(stdout).toContain("Repeats can be legitimate");
  });
});
