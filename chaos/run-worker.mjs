// Starts chaos/crash-worker.mjs and reads back what it did.

import { fork } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const WORKER = fileURLToPath(new URL("./crash-worker.mjs", import.meta.url));

/**
 * @param {object} config See crash-worker.mjs. `events` is the file it reports to.
 * @param {{ env: NodeJS.ProcessEnv, timeoutMs?: number }} options `env` must hold PAYER_SECRET.
 */
export function startWorker(config, { env, timeoutMs = 600_000 }) {
  const child = fork(WORKER, [JSON.stringify(config)], { env, stdio: ["ignore", "ignore", "pipe", "ipc"] });
  let stderr = "";
  child.stderr.on("data", (d) => (stderr += d));
  const timer = setTimeout(() => child.kill("SIGKILL"), timeoutMs);
  const abandon = () => child.kill("SIGKILL");
  process.once("exit", abandon);

  const done = new Promise((resolve, reject) => {
    child.once("error", reject);
    child.once("close", (code, signal) => {
      clearTimeout(timer);
      process.off("exit", abandon);
      const events = existsSync(config.events)
        ? readFileSync(config.events, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l))
        : [];
      const last = (name) => events.findLast((e) => e.event === name);
      const calls = events.filter((e) => e.event === "rpc");
      // The point is the last thing it wrote, and it did not leave by itself.
      const diedAt = events.at(-1)?.event === "dying" && code !== 0 ? events.at(-1).point : null;
      resolve({ code, signal, diedAt, dying: last("dying"), found: last("found"), resumed: last("resumed"), result: last("result"), error: last("error")?.message ?? (code === 0 || diedAt ? null : stderr.trim() || `exit ${code ?? signal}`), calls });
    });
  });
  return {
    done,
    /** Resolves when the worker is holding, or has already ended. */
    ready: Promise.race([new Promise((r) => child.once("message", r)), done]),
    release: () => child.connected && child.send("go"),
  };
}
