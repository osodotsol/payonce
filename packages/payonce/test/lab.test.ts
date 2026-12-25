// The Lab's server side: its settings, its limits, and whole runs on a pretend testnet through the real routes'
// code. Redis is a small server that speaks Upstash's HTTP format.

import { createServer, type IncomingMessage } from "node:http";
import type { AddressInfo } from "node:net";
import { fileURLToPath } from "node:url";
import { Keypair, Networks } from "@stellar/stellar-sdk";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { FAKE_CONTRACT, FakeRpc } from "./support/fake-rpc.js";
import { startWireRpc } from "./support/wire-rpc.js";

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- modules of another workspace
const load = (path: string): Promise<any> => import(/* @vite-ignore */ new URL(`../../../apps/site/lib/${path}`, import.meta.url).href);
const read = async (req: IncomingMessage) => {
  let body = "";
  for await (const chunk of req) body += chunk;
  return body;
};
async function serve(answer: (req: IncomingMessage) => Promise<[status: number, body: unknown]>) {
  const server = createServer(async (req, res) => {
    const [status, body] = await answer(req);
    res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(body));
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, stop: () => new Promise((r) => (server.closeAllConnections(), server.close(r))) };
}

/** The few commands the Lab uses. */
async function fakeRedis() {
  const data = new Map<string, string>();
  const ttl = new Map<string, number>();
  const commands: string[][] = [];
  const run = ([name, key = "", ...args]: string[]): unknown => {
    switch (name) {
      case "GET": return data.get(key) ?? null;
      case "DEL": return Number(data.delete(key));
      case "SET":
        if (args[1] === "NX" && data.has(key)) return null;
        data.set(key, args[0] as string);
        ttl.set(key, Number(args[args.indexOf("EX") + 1]));
        return "OK";
      case "INCRBY": return Number(data.set(key, String(BigInt(data.get(key) ?? 0) + BigInt(args[0] as string))).get(key));
      default: throw new Error(`unexpected command ${name}`);
    }
  };
  const server = await serve(async (req) => {
    if (req.headers.authorization !== "Bearer token") return [401, { error: "WRONGPASS" }];
    const command = JSON.parse(await read(req)) as string[];
    commands.push(command);
    return [200, { result: run(command) }];
  });
  return { ...server, data, ttl, commands };
}

const naive = Keypair.random();
const payonce = Keypair.random();
const settings = (over: Record<string, string | undefined> = {}) => ({
  LAB_NAIVE_SECRET: naive.secret(), LAB_PAYONCE_SECRET: payonce.secret(), LAB_RECEIPT_CONTRACT: FAKE_CONTRACT,
  UPSTASH_REDIS_REST_URL: "https://redis.invalid", UPSTASH_REDIS_REST_TOKEN: "token", ...over,
});

describe("the Lab's settings", () => {
  it("uses the agreed limits, lets the environment change them, and never goes past the ceilings", async () => {
    const { readConfig } = await load("lab/config.ts");
    expect(readConfig(settings()).limits).toEqual({ runsPerIpPerHour: 3, paymentsPerDay: 300, xlmPerDay: 100 });
    expect(readConfig(settings({ LAB_RUNS_PER_IP_HOUR: "1", LAB_PAYMENTS_PER_DAY: "999999", LAB_XLM_PER_DAY: "999999" })).limits).toEqual({ runsPerIpPerHour: 1, paymentsPerDay: 1000, xlmPerDay: 500 });
  });

  it.each([["NETWORK_PASSPHRASE", Networks.PUBLIC], ["LAB_NETWORK_PASSPHRASE", Networks.PUBLIC], ["NETWORK_PASSPHRASE", "Some Other Network"], ["NETWORK_PASSPHRASE", `${Networks.TESTNET} `]])("refuses %s = %s before it looks at anything else", async (name, value) => {
    const { readConfig } = await load("lab/config.ts");
    expect(() => readConfig({ [name]: value })).toThrow(/refused: .* is not Stellar testnet/);
  });

  it.each<[string, Record<string, string | undefined>]>([
    ["a missing key", { LAB_PAYONCE_SECRET: undefined }],
    ["a wrong key", { LAB_NAIVE_SECRET: "SNOTAKEY" }],
    ["one account for both senders", { LAB_NAIVE_SECRET: payonce.secret() }],
    ["a wrong contract", { LAB_RECEIPT_CONTRACT: "GABC" }],
    ["no counter store", { UPSTASH_REDIS_REST_TOKEN: "" }],
    ["a counter store without encryption", { UPSTASH_REDIS_REST_URL: "http://redis.example" }],
    ["a limit that is no number", { LAB_XLM_PER_DAY: "lots" }],
    ["a negative limit", { LAB_PAYMENTS_PER_DAY: "-1" }],
  ])("is off with %s, and never repeats a value", async (_name, over) => {
    const { readConfig } = await load("lab/config.ts");
    let message = "";
    try { readConfig(settings(over)); } catch (e) { message = `${(e as Error).name} ${(e as Error).message}`; }
    expect(message).toMatch(/^LabOff /);
    for (const secret of [naive.secret(), payonce.secret(), "SNOTAKEY"]) expect(message).not.toContain(secret);
  });
});

describe("the limits", () => {
  let redis: Awaited<ReturnType<typeof fakeRedis>>;
  beforeEach(async () => { redis = await fakeRedis(); });
  afterEach(() => redis.stop());
  const gate = async (limits = {}, now = () => new Date("2026-12-25T10:00:00Z")) => {
    const { Gate, Redis } = await load("lab/limits.ts");
    return new Gate(new Redis(redis.url, "token"), { runsPerIpPerHour: 3, paymentsPerDay: 300, xlmPerDay: 100, ...limits }, "salt", now);
  };

  it("gives the lock to one at a time, with an end, and only its holder can give it back", async () => {
    const g = await gate();
    const locks = await Promise.all([g.lock(), g.lock(), g.lock()]);
    const release = locks.find(Boolean);
    expect(locks.filter(Boolean)).toHaveLength(1);
    expect(redis.ttl.get("lab:lock")).toBeGreaterThan(300);
    redis.data.set("lab:lock", "somebody else"); // as if it had run out and been taken
    await release();
    expect(redis.data.get("lab:lock")).toBe("somebody else");
  });

  it("stops a visitor at three runs an hour, and not another visitor", async () => {
    const g = await gate();
    for (const n of [1, 2, 3]) expect(await g.reserve("192.0.2.1", 20, 1n)).toBe(n);
    expect(await g.reserve("192.0.2.1", 20, 1n)).toBe("visitor-limit");
    expect(await g.reserve("192.0.2.2", 20, 1n)).toBe(4);
  });

  it("stops everybody at the payments or the XLM of the day, counts nothing then, and starts again the next day", async () => {
    let day = "2026-12-25";
    const now = () => new Date(`${day}T23:59:00Z`);
    const g = await gate({ paymentsPerDay: 40 }, now);
    expect([await g.reserve("a", 20, 1n), await g.reserve("b", 20, 1n), await g.reserve("c", 20, 1n)]).toEqual([1, 2, "daily-limit"]);
    expect(redis.data.get("lab:payments:2026-12-25")).toBe("40");
    day = "2026-12-26";
    expect(await g.reserve("c", 20, 1n)).toBe(3);
    const x = await gate({ xlmPerDay: 5 }, () => new Date("2026-12-27T00:00:00Z"));
    expect([await x.reserve("d", 1, 30_000_000n), await x.reserve("e", 1, 20_000_000n), await x.reserve("f", 1, 1n)]).toEqual([4, 5, "daily-limit"]);
  });

  it("keeps no address, and every counter of a visitor or a day has an end", async () => {
    await (await gate()).reserve("192.0.2.77", 20, 1n);
    expect(JSON.stringify([...redis.data])).not.toContain("192.0.2.77");
    for (const key of redis.data.keys()) if (key !== "lab:runs") expect(redis.ttl.get(key)).toBeGreaterThan(0);
  });

  it("counts a whole IPv6 /64 as one visitor", async () => {
    const { visitorOf } = await load("lab/limits.ts");
    const same = ["2001:db8:1:2::1", "2001:db8:1:2:ffff::9", "2001:0DB8:0001:0002:0:0:0:5"].map(visitorOf);
    expect(new Set(same)).toEqual(new Set(["2001:db8:1:2"]));
    expect(visitorOf("2001:db8:1:3::1")).not.toBe(same[0]);
    expect([visitorOf("::1"), visitorOf("192.0.2.1")]).toEqual(["0:0:0:0", "192.0.2.1"]);
  });
});

describe("a live run on a pretend testnet", () => {
  type Line = { type: string; [key: string]: unknown };
  let fake: FakeRpc;
  let ledger: Awaited<ReturnType<typeof startWireRpc>>;
  let redis: Awaited<ReturnType<typeof fakeRedis>>;
  let logged: string[];
  const timing = { pollMs: 25, timeoutMs: 400, retryWaitMs: 60, txSeconds: 1, watchMs: 10, sendingMs: 60_000, horizonMs: 30_000 };

  beforeEach(async () => {
    fake = new FakeRpc();
    ledger = await startWireRpc(fake, 100);
    redis = await fakeRedis();
    logged = [];
  });
  afterEach(() => Promise.all([ledger.stop(), redis.stop()]));

  const lab = (over: Record<string, string | undefined> = {}, more = {}) => ({
    env: settings({ UPSTASH_REDIS_REST_URL: redis.url, ...over }), endpoints: { rpcUrl: ledger.url, horizonUrl: ledger.url }, timing, log: (line: string) => logged.push(line), ...more,
  });
  const post = (headers: Record<string, string> = { "x-payonce-lab": "1" }) => new Request("https://lab.example/api/lab/run/", { method: "POST", headers });
  const start = async (o = lab(), request = post()): Promise<{ status: number; lines: Line[]; text: string }> => {
    const res: Response = await (await load("lab/handle.ts")).startRun(request, o);
    const text = await res.text();
    return { status: res.status, text, lines: text.split("\n").filter(Boolean).map((l) => JSON.parse(l) as Line) };
  };
  /** The only answer to a run that may not start: a recorded one, with the reason, and never an error status. */
  const replayed = (why: string) => ({ status: 200, lines: [{ type: "replay", why, message: expect.stringMatching(/recorded run/) }] });

  it("pays through lost replies and ends with the count from Horizon, PayOnce exactly once each", async () => {
    const { lines, text, status } = await start();
    expect(status).toBe(200);
    expect(lines[0]).toMatchObject({ type: "start", payers: { naive: naive.publicKey(), payonce: payonce.publicKey() }, lostReplies: 50 });
    expect(lines.at(-1)).toEqual({ type: "end" });
    const count = lines.find((l) => l.type === "count") as unknown as { outOfTime: boolean; senders: Record<string, { paidOnce: number; paidMoreThanOnce: number; extraPayments: number }>; recipients: { naive: string[]; payonce: string[] }[] };
    expect(count.outOfTime).toBe(false);
    expect(count.senders.payonce).toEqual({ expected: 5, paidOnce: 5, paidMoreThanOnce: 0, extraPayments: 0, missing: 0 });

    // The count is what the ledger has, sender by sender, and not what a sender believes.
    const landed = new Set(fake.history().filter((t) => t.status === "SUCCESS").map((t) => t.hash));
    const listed = count.recipients.flatMap((r) => [...r.naive, ...r.payonce]);
    expect(new Set(listed)).toEqual(landed);
    expect(listed).toHaveLength(landed.size);
    // This run's seed loses replies, so the fault was real, and the naive sender paid somebody again.
    expect(lines.filter((l) => l.type === "send" && l.replyLost && l.sender === "payonce").length).toBeGreaterThan(0);
    expect(count.senders.naive!.paidMoreThanOnce).toBeGreaterThan(0);
    // Every state and every send is tied to a row.
    expect(lines.filter((l) => ["state", "send"].includes(l.type)).every((l) => Number.isInteger(l.index))).toBe(true);
    expect(lines.filter((l) => l.type === "state" && l.sender === "payonce" && l.state === "CONFIRMED")).toHaveLength(5);

    for (const secret of [naive.secret(), payonce.secret(), "token"]) expect(text + logged.join()).not.toContain(secret);
    expect(redis.data.has("lab:lock")).toBe(false);
    expect(redis.data.get(`lab:payments:${new Date().toISOString().slice(0, 10)}`)).toBe("20");
  }, 120_000);

  it("never counts an earlier run's payments, even if the counter store was emptied and the numbers start again", async () => {
    const counts = [];
    for (let i = 0; i < 2; i++) {
      redis.data.clear();
      const { lines } = await start();
      counts.push(lines.find((l) => l.type === "count") as unknown as { recipients: { naive: string[]; payonce: string[] }[] });
    }
    const [first, second] = counts.map((c) => c!.recipients.flatMap((r) => [...r.naive, ...r.payonce]));
    expect(second!.filter((h) => first!.includes(h))).toEqual([]);
    expect(first!.length + second!.length).toBe(fake.history().filter((t) => t.status === "SUCCESS").length);
  }, 180_000);

  it.each<[string, Record<string, string | undefined>, string]>([
    ["the day's payments are used up", { LAB_PAYMENTS_PER_DAY: "19" }, "daily-limit"],
    ["the day's XLM is used up", { LAB_XLM_PER_DAY: "1" }, "daily-limit"],
    ["the visitor has had enough runs", { LAB_RUNS_PER_IP_HOUR: "0" }, "visitor-limit"],
    ["nothing is set up", { LAB_NAIVE_SECRET: undefined }, "off"],
    ["another network is set", { NETWORK_PASSPHRASE: Networks.PUBLIC }, "off"],
    ["the counter store refuses", { UPSTASH_REDIS_REST_TOKEN: "wrong" }, "unavailable"],
    ["the counter store is gone", { UPSTASH_REDIS_REST_URL: "http://127.0.0.1:9" }, "unavailable"],
  ])("shows a recorded run and sends nothing when %s", async (_name, over, why) => {
    expect(await start(lab(over))).toMatchObject(replayed(why));
    expect(fake.received).toEqual([]);
    expect(redis.data.has("lab:lock")).toBe(false);
  });

  it("says it is capped for today in the agreed words", async () => {
    const { lines } = await start(lab({ LAB_PAYMENTS_PER_DAY: "0" }));
    expect(lines[0]!.message).toBe("Live runs are capped for today. Here is a recorded run.");
  });

  it("shows a recorded run while another run holds the lock, and leaves that lock alone", async () => {
    redis.data.set("lab:lock", "another run");
    expect(await start()).toMatchObject(replayed("busy"));
    expect(redis.data.get("lab:lock")).toBe("another run");
    expect([...redis.data.keys()]).toEqual(["lab:lock"]); // it cost the visitor nothing
    expect(fake.received).toEqual([]);
  });

  it.each(["rpcUrl", "horizonUrl"])("sends nothing if the server behind %s is on another network", async (which) => {
    const other = await serve(async (req) => (req.method === "GET" ? [200, { network_passphrase: Networks.PUBLIC }] : [200, { jsonrpc: "2.0", id: (JSON.parse(await read(req)) as { id: number }).id, result: { passphrase: Networks.PUBLIC, protocolVersion: "30" } }]));
    try {
      const o = lab();
      expect(await start({ ...o, endpoints: { ...o.endpoints, [which]: other.url } })).toMatchObject(replayed("unavailable"));
      expect(logged.join()).toMatch(/is not Stellar testnet/);
      expect(fake.received).toEqual([]);
      expect(redis.data.has("lab:lock")).toBe(false);
    } finally {
      await other.stop();
    }
  });

  it("stops at its time limit, still counts, and says the time was up", async () => {
    const { lines } = await start(lab({}, { timing: { ...timing, sendingMs: 300 } }));
    expect(lines.find((l) => l.type === "count")).toMatchObject({ outOfTime: true });
    expect(redis.data.has("lab:lock")).toBe(false);
  }, 60_000);

  it("stops paying and gives the lock back when the visitor leaves", async () => {
    const res: Response = await (await load("lab/handle.ts")).startRun(post(), lab());
    const reader = res.body!.getReader();
    await reader.read();
    await reader.cancel();
    for (const end = Date.now() + 20_000; redis.data.has("lab:lock") && Date.now() < end; ) await new Promise((r) => setTimeout(r, 25));
    expect(redis.data.has("lab:lock")).toBe(false);
    expect(fake.history().length).toBeLessThan(10);
  }, 60_000);

  it("refuses a request from another website", async () => {
    expect((await start(lab(), post({}))).status).toBe(403);
    expect(redis.commands).toEqual([]);
  });

  it("believes the address header only on Vercel, where a visitor cannot set it", async () => {
    const { addressOf } = await load("lab/handle.ts");
    const request = post({ "x-vercel-forwarded-for": "192.0.2.1", "x-forwarded-for": "198.51.100.1" });
    expect([addressOf(request, { VERCEL: "1" }), addressOf(request, {}), addressOf(post(), { VERCEL: "1" })]).toEqual(["192.0.2.1", "unknown", "unknown"]);
  });

  it("tells the page whether live runs are on, and nothing about why not", async () => {
    const { describeLab } = await load("lab/handle.ts");
    expect(await describeLab(lab()).json()).toEqual({ live: true, network: "testnet", recipients: 5, limits: { runsPerIpPerHour: 3, paymentsPerDay: 300, xlmPerDay: 100 } });
    expect(await describeLab(lab({ LAB_NAIVE_SECRET: "x" })).json()).toMatchObject({ live: false });
  });
});

describe("the recorded run", () => {
  it("has the counts and the hashes of the report it is read from", async () => {
    const { loadReports } = await load("evidence.ts");
    const { replayOf } = await load("lab/replay.ts");
    const reports = loadReports(fileURLToPath(new URL("../../../evidence", import.meta.url)));
    const demo = reports.find((r: { kind: string }) => r.kind === "demo");
    const replay = replayOf(demo, "S1");
    expect(replay.payonce).toMatchObject({ expected: 20, paidOnce: 20, paidMoreThanOnce: 0, missing: 0 });
    for (const sender of ["naive", "payonce"] as const) {
      const times = replay.recipients.map((r: Record<string, string[]>) => r[sender]!.length) as number[];
      expect(times.filter((n) => n === 1)).toHaveLength(replay[sender].paidOnce);
      expect(times.filter((n) => n > 1)).toHaveLength(replay[sender].paidMoreThanOnce);
    }
    expect(() => replayOf(demo, "S4")).toThrow(/has no S4/);
  });
});
