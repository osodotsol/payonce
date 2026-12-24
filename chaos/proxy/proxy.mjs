// Fault-injecting JSON-RPC proxy. Sits between PayOnce and a Stellar RPC server and loses, delays or
// changes messages on purpose, from a seed, so that a run can be repeated.

import { createHash } from "node:crypto";
import { appendFileSync } from "node:fs";
import { createServer } from "node:http";

/**
 * Rules per JSON-RPC method, with "*" for every method that has no entry of its own.
 *
 * @typedef {object} Rule
 * @property {number} [dropRequest] Percent of requests never forwarded. The client gets no answer.
 * @property {number} [dropReply] Percent forwarded, with the reply thrown away. The client gets no answer.
 * @property {number} [http5xx] Percent answered with HTTP 503 and never forwarded.
 * @property {number | [number, number]} [delayMs] Wait this long before handling every request; a pair
 *   means a different time for each, between the two. A client that gives up meanwhile does not stop
 *   the request: it is forwarded all the same.
 * @property {Record<string, string | string[]>} [rewriteSendStatus] sendTransaction only: replace the
 *   status in the reply, e.g. { PENDING: "TRY_AGAIN_LATER" }. A list means one of them, by the seed. The
 *   transaction itself is still forwarded.
 * @property {number} [rewritePercent] Percent of matching replies that are replaced. Default 100.
 */

const DRAWN = ["dropRequest", "dropReply", "http5xx"];
const PERCENTS = [...DRAWN, "rewritePercent"];
const SEND_STATUSES = ["PENDING", "DUPLICATE", "TRY_AGAIN_LATER", "ERROR"];
const newCounts = () => ({ calls: 0, forwarded: 0, dropRequest: 0, dropReply: 0, http5xx: 0, delayed: 0, rewritten: 0, upstreamErrors: 0, upstreamRefused: 0 });

/**
 * @param {{ upstream: string, seed: number | string, rules?: Record<string, Rule>, log?: string,
 *   throttle?: () => Promise<void>, onCall?: (entry: object) => void }} options
 *   `log` is a file that gets one JSON line per call. `throttle` is waited for before anything is
 *   forwarded. `onCall` gets every finished call, before the client gets its reply.
 */
export async function startProxy({ upstream, seed, rules = {}, log, throttle, onCall }) {
  let current = checkRules(rules);
  const total = newCounts();
  const methods = {};
  const random = {};
  const stream = (name) => (random[name] ??= generator(`${seed}:${name}`));
  let n = 0;

  const server = createServer(async (req, res) => {
    const started = Date.now();
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const body = Buffer.concat(chunks);
    const call = parse(body);
    if (req.method !== "POST" || typeof call?.method !== "string") return reply(res, 400, '{"error":"expected one JSON-RPC call"}');

    const { method, params } = call;
    const counts = [total, (methods[method] ??= newCounts())];
    const count = (what) => counts.forEach((c) => c[what]++);
    const entry = { n: ++n, at: new Date(started).toISOString(), method, ...subject(params), faults: [], forwarded: false };
    const apply = (fault, counter = fault) => (entry.faults.push(fault), count(counter));
    const done = (outcome) => {
      Object.assign(entry, outcome, { ms: Date.now() - started });
      if (log) appendFileSync(log, `${JSON.stringify(entry)}\n`);
      onCall?.(entry);
    };
    count("calls");

    // One stream per method, and always one draw per fault, so neither other methods nor a change
    // of rules shifts which calls the seed picks.
    const rule = current[method] ?? current["*"] ?? {};
    const next = stream(method);
    const hit = Object.fromEntries(DRAWN.map((p) => [p, next() * 100 < (rule[p] ?? 0)]));

    if (rule.delayMs) {
      apply("delay", "delayed");
      const [min, max] = [rule.delayMs].flat();
      // Drawn apart from the faults, so that adding a delay does not change which calls they hit.
      const wait = max === undefined ? min : min + stream(`${method}:delay`)() * (max - min);
      await new Promise((r) => setTimeout(r, wait));
    }
    // A lost message looks like silence, not an error: leave the socket open until the client gives up.
    if (hit.dropRequest) return apply("dropRequest"), done({ client: "no answer" });
    if (hit.http5xx) return apply("http5xx"), done({ client: 503 }), reply(res, 503, '{"error":"injected by the fault proxy"}');

    let answer;
    let text;
    await throttle?.();
    entry.forwarded = true;
    count("forwarded");
    try {
      answer = await fetch(upstream, { method: "POST", headers: { "content-type": "application/json" }, body, signal: AbortSignal.timeout(60_000) });
      text = await answer.text();
    } catch (e) {
      count("upstreamErrors");
      done({ upstreamError: e.message, client: 502 });
      return reply(res, 502, '{"error":"the upstream RPC server did not answer"}');
    }

    if (!answer.ok) count("upstreamRefused");
    const parsed = parse(text);
    const status = parsed?.result?.status;
    Object.assign(entry, { upstreamHttp: answer.status, ...(status && { status }), ...(parsed?.result?.hash && { txHash: parsed.result.hash }) });
    if (hit.dropReply) return apply("dropReply"), done({ client: "no answer" });

    let rewritten = method === "sendTransaction" ? rule.rewriteSendStatus?.[status] : undefined;
    if (rewritten) {
      const [chance, choice] = [stream("rewrite")(), stream("rewrite")()];
      const options = [rewritten].flat();
      rewritten = chance * 100 < (rule.rewritePercent ?? 100) ? options[Math.floor(choice * options.length)] : undefined;
    }
    if (rewritten && rewritten !== status) {
      apply("rewriteSendStatus", "rewritten");
      entry.rewrittenTo = rewritten;
      parsed.result.status = rewritten;
      delete parsed.result.errorResultXdr;
      text = JSON.stringify(parsed);
    }
    done({ client: answer.status });
    reply(res, answer.status, text);
  });

  await new Promise((resolve, reject) => server.once("error", reject).listen(0, "127.0.0.1", resolve));
  return {
    url: `http://127.0.0.1:${server.address().port}`,
    /** A copy of the counters: totals, and the same per method. */
    get stats() {
      return structuredClone({ ...total, methods });
    },
    /** Replace every rule. Applies to requests that arrive from now on. */
    setRules(next) {
      current = checkRules(next);
    },
    stop: () =>
      new Promise((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections();
      }),
  };
}

/** Refuse a rule that would silently do nothing. */
function checkRules(rules) {
  for (const [method, rule] of Object.entries(rules)) {
    for (const [name, value] of Object.entries(rule)) {
      const where = `rule ${method}.${name}`;
      if (PERCENTS.includes(name)) {
        if (!(value >= 0 && value <= 100)) throw new Error(`${where} must be a percentage from 0 to 100`);
      } else if (name === "delayMs") {
        const [min, max = min, ...rest] = [value].flat();
        if (!(min >= 0 && max >= min) || rest.length) throw new Error(`${where} must be 0 or more, or a pair from low to high`);
      } else if (name === "rewriteSendStatus") {
        if (method !== "sendTransaction") throw new Error(`${where} only applies to sendTransaction`);
        const bad = Object.entries(value).flat(2).find((s) => !SEND_STATUSES.includes(s));
        if (bad) throw new Error(`${where}: ${bad} is not a sendTransaction status`);
      } else {
        throw new Error(`unknown ${where}`);
      }
    }
  }
  return structuredClone(rules);
}

/** What the call is about, short enough to log: the hash looked up, or a fingerprint of the bytes sent. */
function subject(params) {
  if (typeof params?.hash === "string") return { txHash: params.hash };
  if (typeof params?.transaction === "string") {
    return { payload: createHash("sha256").update(params.transaction).digest("hex").slice(0, 16) };
  }
  return {};
}

function parse(text) {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

function reply(res, status, text) {
  res.writeHead(status, { "content-type": "application/json" }).end(text);
}

/** At most `perSecond` calls a second, evenly spaced, for everything that shares it. */
export function createThrottle(perSecond) {
  let next = 0;
  return async () => {
    const at = Math.max(Date.now(), next);
    next = at + 1000 / perSecond;
    const wait = at - Date.now();
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  };
}

/** mulberry32, seeded from any string. */
export function generator(seed) {
  let a = createHash("sha256").update(seed).digest().readUInt32LE(0);
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
