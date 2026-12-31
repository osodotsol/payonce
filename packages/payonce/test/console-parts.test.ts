// What the payout console's page is told: its summary, its banners and its activity, with a pretend PayOnce behind it. The
// real server, killed in the middle of a list, is in console.test.ts.

import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- plain JavaScript modules
type Any = any;
const root = new URL("../../../", import.meta.url);
const load = (path: string): Promise<Any> => import(/* @vite-ignore */ new URL(path, root).href);
const text = (path: string) => readFileSync(new URL(path, root), "utf8").replaceAll("\r\n", "\n");

let dir: string;
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), "payonce-console-parts-")); });
afterEach(async () => {
  await new Promise((r) => setTimeout(r, 20)); // the last write of the activity file
  rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
});

const LIST = [["a", "Ada", "10.5"], ["b", "Ben", "20"]].map(([id, name, amount]) => ({ id, name, amount, address: `G${id}`, asset: "native" })) as { id: string; name: string; amount: string; address: string; asset: string }[];

/** PayOnce as the console sees it. `hold` stops it before that payment, as a slow network would. */
function pretend() {
  const store = new Map<string, Any>();
  const me = {
    store, hold: null as string | null, release: () => {}, watch: null as Any,
    status: (key: string) => store.get(key) ?? null,
    resume: async () => [],
    async payBatch(list: Any[], { onItem }: Any) {
      for (const { key, ...rest } of list) {
        if (me.hold === key) await new Promise<void>((r) => { me.release = r; });
        if (store.get(key)?.state !== "CONFIRMED") {
          const txHash = `hash-${key}`;
          store.set(key, { ...rest, state: "SENT", txHash, reason: null, evidence: null });
          me.watch?.sending(txHash);
          me.watch?.seen(txHash, { status: "SUCCESS", ledger: 7 });
          store.set(key, { ...rest, state: "CONFIRMED", txHash, reason: null, evidence: { txHash, ledger: 7 } });
        }
        onItem({ key, result: store.get(key) });
      }
      return [];
    },
  };
  return me;
}

async function open(payonce: ReturnType<typeof pretend>, more = {}) {
  const [{ createBatch }, { createActivity }] = await Promise.all([load("apps/console/lib/batch.mjs"), load("apps/console/lib/activity.mjs")]);
  const batch = createBatch({ payonce, file: join(dir, "batch.json"), activity: createActivity({ file: join(dir, "activity.json") }), ...more });
  payonce.watch = batch.watch;
  return batch;
}
const settled = (batch: Any) => expect.poll(() => batch.status().running).toBe(false);

describe("the summary", () => {
  it("counts who is paid, who is missing, and what moved out of the list's total", async () => {
    const payonce = pretend();
    const batch = await open(payonce);
    expect(batch.status().summary).toMatchObject({ total: 0, moved: "0 XLM", listTotal: "0 XLM" });
    batch.set(LIST);
    expect(batch.status().summary).toMatchObject({ total: 2, paidOnce: 0, paidTwice: 0, missing: 2, moved: "0 XLM", listTotal: "30.5 XLM" });
    payonce.hold = "b";
    batch.press();
    await expect.poll(() => batch.status().summary.paidOnce).toBe(1);
    expect(batch.status()).toMatchObject({ running: true, banner: null, summary: { missing: 1, moved: "10.5 XLM", counted: null } });
    payonce.release();
    await settled(batch);
    expect(batch.status().summary).toMatchObject({ paidOnce: 2, missing: 0, moved: "30.5 XLM" });
  });

  it("adds up each asset by itself", async () => {
    const batch = await open(pretend());
    batch.set([LIST[0], { ...LIST[1], asset: "USD:GISSUER" }]);
    expect(batch.status().summary.listTotal).toBe("10.5 XLM and 20 USD");
  });

  it("shows somebody the ledger says was paid twice as paid twice, not as paid once", async () => {
    const batch = await open(pretend(), { count: async () => ["b"] });
    batch.set(LIST);
    batch.press();
    await expect.poll(() => batch.status().summary.counted?.state).toBe("done");
    expect(batch.status().summary).toMatchObject({ paidOnce: 1, paidTwice: 1, missing: 0 });
  });

  it("says so when the ledger could not be asked, and the payments stand", async () => {
    const batch = await open(pretend(), { count: async () => { throw new Error("offline"); } });
    batch.set(LIST);
    batch.press();
    await expect.poll(() => batch.status().summary.counted?.state).toBe("failed");
    expect(batch.status()).toMatchObject({ finished: true, trouble: null, summary: { paidOnce: 2 } });
  });
});

describe("the banners", () => {
  it("pressing Pay all again, or loading the same list again, says that nothing was sent, and counts the blocked retries", async () => {
    const batch = await open(pretend());
    batch.set(LIST);
    batch.press();
    await settled(batch);
    expect(batch.status()).toMatchObject({ banner: null, rows: [{ retriesBlocked: 0 }, { retriesBlocked: 0 }] });
    batch.press();
    await settled(batch);
    const nothing = "2 already paid. 0 sent. 0 XLM moved.";
    expect(batch.status()).toMatchObject({ banner: nothing, rows: [{ retriesBlocked: 1 }, { retriesBlocked: 1 }] });
    batch.set(LIST);
    expect(batch.status()).toMatchObject({ banner: nothing, started: false, rows: [{ state: "CONFIRMED" }, { state: "CONFIRMED" }] });
    batch.press();
    await settled(batch);
    expect(batch.status()).toMatchObject({ banner: nothing, rows: [{ retriesBlocked: 2 }, { retriesBlocked: 2 }] });
  });

  it("a list with new people on it says who is still to be paid, and then what moved", async () => {
    const batch = await open(pretend());
    batch.set(LIST.slice(0, 1));
    batch.press();
    await settled(batch);
    batch.set(LIST);
    expect(batch.status().banner).toBe("1 of 2 are already paid. Pay all sends only the others.");
    batch.press();
    await settled(batch);
    expect(batch.status().banner).toBe("1 already paid. 1 sent. 20 XLM moved.");
  });

  it("after a restart it says how many were left, goes on by itself, and says when they are done", async () => {
    const payonce = pretend();
    payonce.hold = "b";
    const before = await open(payonce);
    before.set(LIST);
    before.press();
    await expect.poll(() => before.status().summary.paidOnce).toBe(1);

    // Another process with the same files; the first one never goes on.
    const after = await open(payonce);
    after.resume();
    expect(after.status()).toMatchObject({ running: true, banner: "Found 1 unfinished payment from before. Going on finishes them; nobody is paid twice." });
    payonce.hold = null;
    payonce.release();
    await settled(after);
    expect(after.status()).toMatchObject({ finished: true, banner: "The 1 unfinished payment from before is finished.", summary: { paidOnce: 2, missing: 0 } });
  });

  it("if going on stops, it says to press Go on", async () => {
    const payonce = pretend();
    payonce.hold = "b";
    const before = await open(payonce);
    before.set(LIST);
    before.press();
    await expect.poll(() => before.status().summary.paidOnce).toBe(1);
    payonce.resume = async () => { throw new Error("the disk is full"); };
    const after = await open(payonce);
    after.resume();
    await settled(after);
    expect(after.status()).toMatchObject({ trouble: "the disk is full", banner: "Found 1 unfinished payment from before. Go on finishes them; nobody is paid twice." });
  });
});

describe("the activity", () => {
  const activity = async (more = {}) => (await load("apps/console/lib/activity.mjs")).createActivity({ file: join(dir, "activity.json"), ...more });
  const lines = (a: Any) => a.list().map((e: { text: string }) => e.text).toReversed();

  it("tells a payment in plain words, and says no reply only when there was none", async () => {
    const a = await activity();
    a.sending("a", "h1");
    a.sending("a", "h1");
    a.noReply("h1");
    a.sending("a", "h1");
    a.seen("a", "h1", { status: "SUCCESS", ledger: 9 });
    a.seen("a", "h1", { status: "SUCCESS", ledger: 9 });
    a.repeated("a");
    a.repeated("a");
    expect(lines(a)).toEqual([
      "Sent.", "Stellar does not show it yet. Sending the same signed payment again.", "No reply. Sending the same signed payment again.",
      "Stellar confirmed it, in ledger 9.", "Already paid, nothing sent.",
    ]);
    expect(a.list()[0]).toMatchObject({ times: 2 });
    expect([a.blocked("a"), a.landedFor("a"), a.blocked("b")]).toEqual([2, 1, 0]);
  });

  it("tells a new transaction from the same one sent again", async () => {
    const a = await activity();
    a.sending("a", "h1");
    a.sending("a", "h2");
    expect(lines(a).at(-1)).toBe("The earlier transaction can no longer pay. Sent a new one.");
  });

  it("never names Stellar in a dry run", async () => {
    const a = await activity({ dryRun: true });
    a.sending("a", "h1");
    a.sending("a", "h1");
    a.seen("a", "h1", { status: "FAILED", ledger: 9 });
    a.seen("a", "h1", { status: "SUCCESS", ledger: 9 });
    expect(lines(a).join()).not.toMatch(/Stellar|testnet/);
  });

  it("is still there after a restart, and a broken file only empties it", async () => {
    const a = await activity();
    a.sending("a", "h1");
    a.repeated("a");
    await new Promise((r) => setTimeout(r, 50));
    const b = await activity();
    expect([lines(b), b.blocked("a")]).toEqual([["Sent.", "Already paid, nothing sent."], 1]);
    (await import("node:fs")).writeFileSync(join(dir, "activity.json"), "{");
    expect((await activity()).list()).toEqual([]);
  });
});

describe("the page", () => {
  const [html, js, css] = ["index.html", "app.js", "style.css"].map((f) => text(`apps/console/public/${f}`)) as [string, string, string];

  it("has the site's colours, fonts and button", () => {
    const site = text("apps/site/app/globals.css");
    for (const name of ["ink", "quiet", "line", "paper", "mist", "link", "red", "green", "edge", "night", "night-line", "night-quiet", "night-red", "r", "gutter"]) {
      const value = (sheet: string) => new RegExp(`--${name}: ([^;]+);`).exec(sheet)?.[1];
      expect(value(css), name).toBe(value(site));
      expect(value(site), name).toBeTruthy();
    }
    for (const font of ["newsreader", "public-sans"]) expect(css).toContain(`url("/${font}.woff2")`);
  });

  it("names testnet only where it is not a dry run, and links transactions only there", () => {
    expect(html).not.toMatch(/testnet/i);
    expect(js).toContain('data.dryRun ? "Dry run, pretend ledger" : "Stellar testnet"');
    const link = js.slice(js.indexOf("function transaction("), js.indexOf("function row("));
    expect(link.indexOf("if (dryRun) return")).toBeLessThan(link.indexOf("https://stellar.expert/explorer/testnet/tx/"));
    expect(js.split("stellar.expert/explorer")).toHaveLength(2);
    expect(js).not.toMatch(/innerHTML/);
  });

  it("asks no other website for anything", () => {
    expect(html + css).not.toMatch(/https?:\/\//);
  });
});
