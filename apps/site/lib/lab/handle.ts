// The Lab's two requests. A run that may not start is not an error: the answer says why in plain words, and the
// page shows a recorded run from evidence/ in its place.

import { assertNoSecret } from "../../../../chaos/secrets.mjs";
import { DEFAULTS, LabOff, MAX_PAYMENTS_PER_RUN, MAX_STROOPS_PER_RUN, NetworkRefused, RECIPIENTS, readConfig, readLimits, type LabConfig } from "./config";
import { Gate, Redis, type Blocked } from "./limits";
import { PUBLIC_TESTNET, TIMING, assertTestnet, readAccounts, runLab, type Endpoints, type LabEvent, type Timing } from "./run";

export type Why = Blocked | "off" | "unavailable";
export type Answer = LabEvent | { type: "replay"; why: Why; message: string };

/** What the visitor reads when no live run is made. Each says that what follows was recorded. */
export const MESSAGES: Record<Why, string> = {
  busy: "Another visitor's live run is using the payer accounts right now. Here is a recorded run; try again in a few minutes.",
  "visitor-limit": "You have used your live runs for this hour. Here is a recorded run.",
  "daily-limit": "Live runs are capped for today. Here is a recorded run.",
  off: "Live runs are switched off on this server. Here is a recorded run.",
  unavailable: "A live run cannot be made right now. Here is a recorded run.",
};

export interface Lab { env: Record<string, string | undefined>; endpoints?: Endpoints; timing?: Timing; log?: (line: string) => void }

const JSON_HEADERS = { "content-type": "application/json", "cache-control": "no-store" };
const LINES = { "content-type": "application/x-ndjson; charset=utf-8", "cache-control": "no-store, no-transform", "x-content-type-options": "nosniff" };
const RESERVE = 10_000_000n; // each payer also has to keep its own minimum balance

/** Vercel sets this header itself, so a visitor cannot choose it. Elsewhere everybody counts as one visitor. */
export const addressOf = (request: Request, env: Lab["env"]) =>
  (env.VERCEL && request.headers.get("x-vercel-forwarded-for")?.split(",")[0]?.trim()) || "unknown";

/** GET: may runs be live here, and within which limits. */
export function describeLab({ env }: Lab): Response {
  let live = true;
  let limits = DEFAULTS;
  try {
    readConfig(env);
    limits = readLimits(env);
  } catch {
    live = false;
  }
  return new Response(JSON.stringify({ live, network: "testnet", recipients: RECIPIENTS, limits }), { headers: JSON_HEADERS });
}

/** POST: one live run, as lines of JSON while it happens. */
export async function startRun(request: Request, { env, endpoints = PUBLIC_TESTNET, timing = TIMING, log = console.error }: Lab): Promise<Response> {
  // Another website cannot send this header, so it cannot use up a visitor's runs.
  if (request.headers.get("x-payonce-lab") !== "1") return new Response(JSON.stringify({ error: "missing header" }), { status: 403, headers: JSON_HEADERS });
  const replay = (why: Why) => new Response(`${JSON.stringify({ type: "replay", why, message: MESSAGES[why] } satisfies Answer)}\n`, { headers: LINES });
  /** For the server's own log. Kinds of errors only: texts could hold an address or a key. */
  const note = (what: string, e: unknown) => log(`lab: ${what}: ${e instanceof LabOff || e instanceof NetworkRefused ? e.message : e instanceof Error ? e.name : "unknown"}`);

  let config: LabConfig;
  try {
    config = readConfig(env);
  } catch (e) {
    note("no live runs", e);
    return replay("off");
  }

  let release: (() => Promise<void>) | null = null;
  const giveBack = async () => {
    await release?.().catch((e) => note("the lock was not given back and runs out by itself", e));
    release = null;
  };
  try {
    const gate = new Gate(new Redis(config.redis.url, config.redis.token), config.limits, config.payonce.secret());
    release = await gate.lock();
    if (!release) return replay("busy");
    await assertTestnet(endpoints);
    const { funded, missing } = await readAccounts(config, endpoints, MAX_STROOPS_PER_RUN + BigInt(RECIPIENTS) * 10_000_000n + RESERVE);
    if (!funded) {
      log("lab: a payer account does not exist or is nearly empty");
      await giveBack();
      return replay("unavailable");
    }
    const reserved = await gate.reserve(addressOf(request, env), MAX_PAYMENTS_PER_RUN, MAX_STROOPS_PER_RUN + BigInt(missing.length) * 10_000_000n);
    if (typeof reserved !== "number") {
      await giveBack();
      return replay(reserved);
    }

    const gone = new AbortController();
    const encoder = new TextEncoder();
    const body = new ReadableStream<Uint8Array>({
      async start(controller) {
        const emit = (event: LabEvent) => {
          if (gone.signal.aborted) return;
          const line = JSON.stringify(event);
          assertNoSecret(line, config.payonce.secret());
          assertNoSecret(line, config.naive.secret());
          controller.enqueue(encoder.encode(`${line}\n`));
        };
        try {
          await runLab({ config, endpoints, timing, runNumber: reserved, missing, emit, signal: gone.signal });
          emit({ type: "end" });
        } catch (e) {
          note("a run stopped", e);
          emit({ type: "stopped", message: "The live run stopped before it could be counted, because testnet did not answer in time. It proves nothing either way. Here is a recorded run." });
        } finally {
          await giveBack();
          if (!gone.signal.aborted) controller.close();
        }
      },
      cancel: () => gone.abort(),
    });
    return new Response(body, { headers: LINES });
  } catch (e) {
    note("a run could not start", e);
    await giveBack();
    return replay("unavailable");
  }
}
