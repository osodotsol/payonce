// The fault proxy, against a local fake upstream.

import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- plain JavaScript module
const { startProxy, createThrottle }: any = await import(/* @vite-ignore */ new URL("../../../chaos/proxy/proxy.mjs", import.meta.url).href);

let upstream: Server;
let url: string;
let dir: string;
/** What reached the upstream, in order. */
let received: { method: string; params: unknown }[];
let proxies: { stop(): Promise<void> }[];

beforeEach(async () => {
  received = [];
  proxies = [];
  dir = mkdtempSync(join(tmpdir(), "payonce-proxy-"));
  upstream = createServer(async (req, res) => {
    let body = "";
    for await (const chunk of req) body += chunk;
    const { method, params } = JSON.parse(body);
    received.push({ method, params });
    const result = method === "sendTransaction" ? { status: "PENDING", hash: "aa", errorResultXdr: "x" } : { sequence: received.length };
    res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ jsonrpc: "2.0", id: 1, result }));
  });
  await new Promise<void>((r) => upstream.listen(0, "127.0.0.1", r));
  url = `http://127.0.0.1:${(upstream.address() as AddressInfo).port}`;
});

afterEach(async () => {
  await Promise.all(proxies.map((p) => p.stop()));
  upstream.closeAllConnections();
  await new Promise((r) => upstream.close(r));
  rmSync(dir, { recursive: true, force: true });
});

const start = async (rules: object, seed: number | string = 1, log?: string) => {
  const proxy = await startProxy({ upstream: url, seed, rules, log });
  proxies.push(proxy);
  return proxy;
};

/** One call. A client that gets no answer within the limit reports "timeout". The default is long: on a busy machine a correct answer can take over 5 s (F-50). */
async function call(to: string, method: string, params: object = {}, limit = 60_000) {
  try {
    const res = await fetch(to, { method: "POST", body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }), signal: AbortSignal.timeout(limit) });
    return { status: res.status, body: await res.json() };
  } catch (e) {
    if ((e as Error).name === "TimeoutError") return "timeout";
    throw e;
  }
}

describe("fault proxy", { timeout: 120_000 }, () => {
  it("passes calls through unchanged when there are no rules", async () => {
    const proxy = await start({});
    const viaProxy = await call(proxy.url, "sendTransaction", { transaction: "AAAA" });
    expect(viaProxy).toEqual(await call(url, "sendTransaction", { transaction: "AAAA" }));
    expect(received[0]).toEqual(received[1]);
    expect(proxy.stats).toMatchObject({ calls: 1, forwarded: 1, methods: { sendTransaction: { calls: 1 } } });
  });

  it("dropRequest: never forwarded, and the client gets no answer", async () => {
    const proxy = await start({ sendTransaction: { dropRequest: 100 } });
    expect(await call(proxy.url, "sendTransaction", {}, 200)).toBe("timeout");
    expect(received).toEqual([]);
    expect(proxy.stats).toMatchObject({ calls: 1, forwarded: 0, dropRequest: 1 });
  });

  it("dropReply: forwarded, and the client gets no answer", async () => {
    const proxy = await start({ sendTransaction: { dropReply: 100 } });
    expect(await call(proxy.url, "sendTransaction", {}, 500)).toBe("timeout");
    expect(received.map((r) => r.method)).toEqual(["sendTransaction"]);
    expect(proxy.stats).toMatchObject({ forwarded: 1, dropReply: 1 });
  });

  it("http5xx: answers 503 without forwarding", async () => {
    const proxy = await start({ getTransaction: { http5xx: 100 } });
    expect(await call(proxy.url, "getTransaction", { hash: "aa" })).toMatchObject({ status: 503 });
    expect(received).toEqual([]);
  });

  it("delayMs: answers late, but correctly", async () => {
    const proxy = await start({ getLatestLedger: { delayMs: 150 } });
    const before = performance.now();
    expect(await call(proxy.url, "getLatestLedger")).toMatchObject({ status: 200, body: { result: { sequence: 1 } } });
    expect(performance.now() - before).toBeGreaterThanOrEqual(140);
  });

  it("rewriteSendStatus: changes the reply, not what was sent", async () => {
    const proxy = await start({ sendTransaction: { rewriteSendStatus: { PENDING: "TRY_AGAIN_LATER" } } });
    const answer = await call(proxy.url, "sendTransaction", { transaction: "AAAA" });
    expect(answer).toMatchObject({ body: { result: { status: "TRY_AGAIN_LATER", hash: "aa" } } });
    expect(received).toEqual([{ method: "sendTransaction", params: { transaction: "AAAA" } }]);
    expect(proxy.stats.rewritten).toBe(1);
  });

  it("rewritePercent: falsifies some replies, from a list, the same ones for the same seed", async () => {
    const rules = { sendTransaction: { rewriteSendStatus: { PENDING: ["TRY_AGAIN_LATER", "ERROR"] }, rewritePercent: 50 } };
    const statuses = async () => {
      const proxy = await start(rules, "s");
      const out: string[] = [];
      for (let i = 0; i < 30; i++) out.push(((await call(proxy.url, "sendTransaction")) as { body: { result: { status: string } } }).body.result.status);
      return out;
    };
    const first = await statuses();
    expect(new Set(first)).toEqual(new Set(["PENDING", "TRY_AGAIN_LATER", "ERROR"]));
    expect(await statuses()).toEqual(first);
  });

  it("delayMs as a pair: a client that gives up does not stop its request", async () => {
    const proxy = await start({ sendTransaction: { delayMs: [100, 200] } });
    expect(await call(proxy.url, "sendTransaction", {}, 30)).toBe("timeout");
    await expect.poll(() => received.length).toBe(1);
  });

  it("onCall sees each call before the client gets the reply", async () => {
    const seen: string[] = [];
    const proxy = await startProxy({ upstream: url, seed: 1, onCall: (e: { method: string; forwarded: boolean }) => seen.push(`${e.method} ${e.forwarded}`) });
    proxies.push(proxy);
    await call(proxy.url, "sendTransaction");
    expect(seen).toEqual(["sendTransaction true"]);
  });

  it("a shared throttle spaces calls out", async () => {
    const throttle = createThrottle(50);
    const before = performance.now();
    await Promise.all(Array.from({ length: 11 }, throttle));
    expect(performance.now() - before).toBeGreaterThanOrEqual(180);
  });

  it("a method's own rule replaces the * rule", async () => {
    const proxy = await start({ "*": { http5xx: 100 }, getLatestLedger: {} });
    expect(await call(proxy.url, "getLatestLedger")).toMatchObject({ status: 200 });
    expect(await call(proxy.url, "getTransaction")).toMatchObject({ status: 503 });
  });

  it("setRules takes effect at once, and stats is a copy", async () => {
    const proxy = await start({ "*": { http5xx: 100 } });
    expect(await call(proxy.url, "getLatestLedger")).toMatchObject({ status: 503 });
    proxy.setRules({});
    expect(await call(proxy.url, "getLatestLedger")).toMatchObject({ status: 200 });
    proxy.stats.calls = 99;
    expect(proxy.stats.calls).toBe(2);
  });

  it("the seed decides which calls fail, whatever other methods do in between", async () => {
    const pattern = async (seed: number, noise: boolean) => {
      const proxy = await start({ "*": { http5xx: 40 } }, seed);
      const out: number[] = [];
      for (let i = 0; i < 40; i++) {
        if (noise) await call(proxy.url, "getLatestLedger");
        out.push(((await call(proxy.url, "getTransaction")) as { status: number }).status);
      }
      return out;
    };
    const first = await pattern(7, false);
    expect(await pattern(7, true)).toEqual(first);
    expect(await pattern(8, false)).not.toEqual(first);
    const failed = first.filter((s) => s === 503).length;
    expect(failed).toBeGreaterThan(5);
    expect(failed).toBeLessThan(28);
  });

  it("logs every call and fault as one JSON line, without the transaction bytes", async () => {
    const log = join(dir, "proxy.jsonl");
    const proxy = await start({ sendTransaction: { rewriteSendStatus: { PENDING: "DUPLICATE" } }, getTransaction: { dropRequest: 100 } }, 1, log);
    await call(proxy.url, "sendTransaction", { transaction: "SIGNEDBYTES" });
    await call(proxy.url, "getTransaction", { hash: "bb" }, 100);
    const text = readFileSync(log, "utf8");
    expect(text.trim().split("\n").map((l) => JSON.parse(l))).toMatchObject([
      { n: 1, method: "sendTransaction", faults: ["rewriteSendStatus"], forwarded: true, status: "PENDING", rewrittenTo: "DUPLICATE", client: 200 },
      { n: 2, method: "getTransaction", txHash: "bb", faults: ["dropRequest"], forwarded: false, client: "no answer" },
    ]);
    expect(text).not.toContain("SIGNEDBYTES");
  });

  it("answers 502 when the upstream is down, and 400 to anything that is not one call", async () => {
    const down = await startProxy({ upstream: "http://127.0.0.1:1", seed: 1 });
    proxies.push(down);
    expect(await call(down.url, "getLatestLedger")).toMatchObject({ status: 502 });
    expect(down.stats.upstreamErrors).toBe(1);
    const batch = await fetch(down.url, { method: "POST", body: "[]" });
    expect(batch.status).toBe(400);
  });

  it.each([
    [{ sendTransaction: { dropReplies: 30 } }, /unknown rule sendTransaction.dropReplies/],
    [{ "*": { dropReply: 130 } }, /percentage/],
    [{ "*": { delayMs: -1 } }, /0 or more/],
    [{ "*": { delayMs: [50, 10] } }, /low to high/],
    [{ sendTransaction: { rewritePercent: 101 } }, /percentage/],
    [{ getTransaction: { rewriteSendStatus: {} } }, /only applies to sendTransaction/],
    [{ sendTransaction: { rewriteSendStatus: { PENDING: "LATER" } } }, /LATER is not/],
  ])("refuses a rule that would silently do nothing: %j", async (rules, message) => {
    await expect(startProxy({ upstream: url, seed: 1, rules })).rejects.toThrow(message);
  });
});
