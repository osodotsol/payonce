// Live test of the payout console: its process is killed in the middle of a list of 20, a new one is started,
// and Horizon must show every recipient paid once. Pass rules: evidence/PROTOCOL-console.txt.
// Command: node scripts/live/console-kill.mjs
// Proves: The payout console, killed in the middle of 20 payments and started again, pays each recipient exactly once, counted from Horizon alone.

import { spawn } from "node:child_process";
import { mkdirSync } from "node:fs";
import { createServer } from "node:net";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Keypair } from "@stellar/stellar-sdk";
import { createAccounts, friendbotAccount } from "../../chaos/accounts.mjs";
import { audit, getJson } from "../../chaos/audit/audit.mjs";
import { DRY_RUN, startDryRun } from "../../chaos/dry-run.mjs";
import { writeSums } from "../evidence-sums.mjs";
import { main, newReport, passes } from "./lib.mjs";

const CONSOLE = fileURLToPath(new URL("../../apps/console/server.mjs", import.meta.url));
const NAMESPACE = "payout-console"; // the console's own, see apps/console/server.mjs
const KILL_AFTER = 5;
const FINAL = ["CONFIRMED", "NEEDS_ATTENTION", "REFUSED"];

const freePort = () =>
  new Promise((resolve, reject) => {
    const probe = createServer().once("error", reject).listen(0, "127.0.0.1", () => {
      const { port } = probe.address();
      probe.close(() => resolve(port));
    });
  });

/** One console process, driven through its own HTTP API like the page does. */
function startConsole(ctx, { port, data, name }) {
  const child = spawn(process.execPath, [...(ctx.nodeArgs ?? []), CONSOLE], {
    env: { ...ctx.workerEnv, NETWORK_PASSPHRASE: ctx.passphrase, RECEIPT_CONTRACT: ctx.receiptContract ?? "", RPC_URL: ctx.rpcUrl, PORT: String(port), CONSOLE_DATA: data, ...ctx.consoleEnv },
    stdio: ["ignore", "pipe", "pipe"],
  });
  const output = [];
  for (const stream of [child.stdout, child.stderr]) stream.setEncoding("utf8").on("data", (text) => output.push(...text.split(/\r?\n/).filter(Boolean)));
  let exit = null;
  const exited = new Promise((resolve) => {
    child.once("error", (e) => { exit = { error: e.message }; resolve(exit); });
    child.once("exit", (code, signal) => { exit = { code, signal }; resolve(exit); });
  });
  const url = `http://127.0.0.1:${port}/api/`;
  const post = async (path, body) => {
    const res = await fetch(url + path, { method: "POST", headers: { "x-payout-console": "1" }, body });
    if (!res.ok) throw new Error(`the console answered ${res.status} to ${path}: ${await res.text()}`);
  };
  const batch = async () => (await fetch(`${url}batch`, { signal: AbortSignal.timeout(10_000) })).json();
  return {
    pid: child.pid,
    output,
    load: (csv) => post("batch", csv),
    pay: () => post("pay"),
    kill: async () => { child.kill("SIGKILL"); return exited; },
    /** Ask until `done`. Gives up if the process ends or nothing comes of it in time. */
    async until(what, done) {
      const end = Date.now() + (ctx.patienceMs ?? 15 * 60_000);
      for (;;) {
        const seen = await batch().catch(() => null);
        if (seen && done(seen)) return seen;
        if (exit) throw new Error(`the ${name} ended by itself (${JSON.stringify(exit)}): ${output.slice(-3).join(" / ")}`);
        if (Date.now() > end) throw new Error(`waited too long until ${what}${seen?.trouble ? ` (${seen.trouble})` : ""}`);
        await ctx.sleep(ctx.watchMs ?? 250);
      }
    },
  };
}

const states = (batch) => batch.rows.reduce((n, r) => ({ ...n, [r.state]: (n[r.state] ?? 0) + 1 }), {});

/**
 * With `ctx.token`, the list is paid in an issued asset: { name, asset, unit, startingBalance, amountOf, prepare }. `prepare` makes the token once the
 * recipients exist, and gives the ledger in which that was done. Gives what the caller needs for checks of its own.
 */
export async function scenario(ctx) {
  const { report, horizonUrl, token = null } = ctx;
  const asset = token?.asset ?? "native";
  const mode = ctx.receiptContract ? "receipt" : "classic";
  const client = new ctx.lib.RpcClient({ rpcUrl: ctx.rpcUrl, networkPassphrase: ctx.passphrase, server: ctx.server });
  const count = ctx.recipients ?? 20;
  report.observe("mode", mode);

  // 1. Recipients that nobody else knows, each with an amount of its own: 0.1000001, 0.1000002, ... Their keys never leave this process.
  const recipients = Array.from({ length: count }, () => Keypair.random()).map((keypair, i) => ({
    id: `${token?.name ?? "console-kill"}:${ctx.runId}:${i + 1}`, address: keypair.publicKey(), keypair, amount: token?.amountOf(i) ?? `0.1${String(i + 1).padStart(6, "0")}`,
  }));
  ctx.say(`  ..   creating ${count} recipient accounts`);
  const created = await createAccounts({ client, funder: ctx.keypair, pollMs: ctx.watchMs ?? 1000 }, recipients.map((r) => ({ address: r.address, amount: token?.startingBalance ?? "1" })));
  let setup = await client.getTx(created.at(-1));
  for (const hash of created) report.transaction(hash, (await client.getTx(hash)).ledger, "SUCCESS");
  if (token) setup = { ledger: await token.prepare(client, recipients) };

  const manifest = {
    runId: ctx.runId, network: "testnet", payers: [ctx.payer], complete: false,
    ...(mode === "receipt" && { keyNamespace: `${ctx.passphrase}|${NAMESPACE}`, receiptContract: ctx.receiptContract }),
    expected: recipients.map((r) => ({ businessKey: r.id, recipient: r.address, amount: r.amount, asset, mode })),
  };
  /** Count on Horizon, once it shows everything that can have landed by now. */
  const countPayments = async (when) => {
    const target = (await client.latestLedger()) + 2;
    for (let i = 0; (await getJson(horizonUrl))?.history_latest_ledger < target; i++) {
      if (i === 90) throw new Error(`Horizon did not reach ledger ${target} in time`);
      await ctx.sleep(ctx.watchMs ?? 2000);
    }
    const result = await audit(manifest, { horizonUrl });
    // The payer may have a history. Only what came after the recipients were created belongs to this run.
    const others = result.outside.filter((p) => p.ledger > setup.ledger);
    const { expected, paidOnce, paidMoreThanOnce, missing, unexpected, failedTransactions } = result.summary;
    const counted = { atLedger: target, expected, paidOnce, paidMoreThanOnce, missing, unexpected, otherPayments: others.length, failedTransactions };
    report.observe(`Horizon ${when}`, counted);
    ctx.say(`  ..   Horizon ${when}: ${paidOnce} of ${expected} paid once, ${paidMoreThanOnce} more than once, ${missing} not paid`);
    return { ...result, others };
  };

  const data = join(ctx.workDir, "console-data");
  mkdirSync(data, { recursive: true });
  const port = await freePort();
  const csv = ["id,name,address,amount,asset", ...recipients.map((r, i) => `${r.id},Recipient ${i + 1},${r.address},${r.amount},${asset}`)].join("\n");
  const consoles = [];
  const launch = (name) => {
    const started = startConsole(ctx, { port, data, name });
    consoles.push(started);
    ctx.say(`  ..   ${name}: PID ${started.pid}`);
    return started;
  };

  try {
    // 2 and 3. Pay, and kill the process in the middle.
    const first = launch("first process");
    await first.until("the console answers", () => true);
    await first.load(csv);
    await first.pay();
    const killAfter = Math.min(KILL_AFTER, Math.floor(count / 3));
    const atKill = await first.until("some rows are paid", (b) => b.rows.filter((r) => r.state === "CONFIRMED").length >= killAfter && !b.finished);
    const exit = await first.kill();
    const killedAt = Date.now();
    ctx.say(`  ..   killed PID ${first.pid}; its last answer: ${JSON.stringify(states(atKill))}`);
    report.observe("at the kill", { pid: first.pid, exit, states: states(atKill) });

    // 4. What had landed by then.
    const between = await countPayments("before the restart");
    const paidBefore = between.summary.paidOnce;
    report.check("R1: the process was killed, and in the middle of the list", exit.signal === "SIGKILL" && !atKill.finished && paidBefore >= 1 && paidBefore < count && between.summary.paidMoreThanOnce === 0, { exit, ...between.summary });

    // 5. A new process on the same folder. Nobody presses anything.
    const second = launch("second process");
    const end = await second.until("the list is finished", (b) => b.rows.length > 0 && b.rows.every((r) => FINAL.includes(r.state)) && !b.running);
    report.observe("after the restart", { pid: second.pid, states: states(end), secondsFromKillToFinished: Math.round((Date.now() - killedAt) / 1000) });
    report.check("R2: another process finished the list by itself, every row CONFIRMED", second.pid !== first.pid && end.rows.length === count && end.rows.every((r) => r.state === "CONFIRMED"), { states: states(end) });

    const once = (r) => r.summary.paidOnce === count && r.summary.paidMoreThanOnce === 0 && r.summary.missing === 0 && r.summary.unexpected === 0;
    const after = await countPayments("after the restart");
    report.check(`R3: Horizon shows each of the ${count} recipients paid exactly once${token ? ` in ${token.unit}` : ""}`, once(after), after.summary);

    // 6. The same list once more.
    await second.load(csv);
    await second.pay();
    const again = await second.until("the repeated list is finished", (b) => b.started && !b.running);
    const last = await countPayments("after paying the same list again");
    report.check("R4: paying the same list again changed nothing on Horizon", once(last) && again.rows.every((r) => r.state === "CONFIRMED"), { ...last.summary, states: states(again) });
    report.check("R5: the payer made no other payment during the run", last.others.length === 0, last.others);

    const rows = last.rows.map((row, i) => {
      const shown = end.rows.find((r) => r.id === row.businessKey);
      return { ...(token && { id: row.businessKey, asset, key: row.onChainKey }), recipient: row.recipient, amount: recipients[i].amount, timesPaid: row.timesPaid, hashes: row.payments.map((p) => p.hash), consoleSays: { state: shown?.state, txHash: shown?.evidence?.txHash } };
    });
    report.observe("per recipient", rows);
    report.check("R6: the console reports the transactions that Horizon shows", rows.every((r) => r.hashes.length === 1 && r.hashes[0] === r.consoleSays.txHash), rows.filter((r) => r.hashes[0] !== r.consoleSays.txHash));
    for (const p of last.rows.flatMap((r) => r.payments)) report.transaction(p.hash, p.ledger, "SUCCESS");
    for (const f of last.failed) report.transaction(f.hash, f.ledger, "FAILED");
    return { client, rows, payments: last.rows };
  } finally {
    await Promise.all(consoles.map((c) => c.kill()));
    report.observe("what the console printed", consoles.map((c) => ({ pid: c.pid, lines: c.output })));
  }
}

/** A scenario on a pretend ledger. Never evidence, so it writes no report. */
export async function dryRun({ name = "console-kill", run = scenario, receiptContract } = {}) {
  const { mkdtempSync, rmSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { Networks, rpc } = await import("@stellar/stellar-sdk");
  console.log(DRY_RUN);
  const world = await startDryRun(500);
  const workDir = mkdtempSync(join(tmpdir(), "payonce-console-kill-"));
  try {
    const keypair = await friendbotAccount(world.url);
    const report = newReport(name, console.log);
    await run({
      receiptContract, lib: await import("payonce"), report, say: console.log, keypair, payer: keypair.publicKey(), passphrase: Networks.TESTNET,
      rpcUrl: world.url, horizonUrl: world.url, server: new rpc.Server(world.url, { allowHttp: true }), workDir,
      runId: "dry-run", sleep: (ms) => new Promise((r) => setTimeout(r, ms)), watchMs: 50, patienceMs: 120_000,
      workerEnv: { ...process.env, PAYER_SECRET: keypair.secret() }, consoleEnv: { CONSOLE_DRY_RUN: "1", POLL_MS: "100", LOCK_TTL_MS: "2000" },
    });
    const ok = passes(report.data, null);
    console.log(`${ok ? "PASS" : "FAIL"} ${name}, DRY RUN: this proves nothing about testnet, and no report was written`);
    process.exitCode = ok ? 0 : 1;
  } finally {
    await world.stop();
    rmSync(workDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
}

if (import.meta.main && process.argv.includes("--dry-run")) await dryRun();
else if (import.meta.main) {
  const report = await main({
    name: "console-kill",
    needs: ["PAYER_SECRET", ...(process.env.RECEIPT_CONTRACT?.trim() ? ["RECEIPT_CONTRACT"] : [])],
    tests: [],
    scenario,
    help: `
console-kill: pays 20 new testnet accounts with the payout console, kills the console's process in the middle,
starts it again, and counts on Horizon how often each account was paid. Pass rules, fixed before any run:
evidence/PROTOCOL-console.txt.

Environment:
  PAYER_SECRET      secret key of a funded testnet account. Never printed or written.
  RECEIPT_CONTRACT  optional: use receipt mode with this contract (C...). Without it, classic mode.

Run from the repo root, after npm run build:  node scripts/live/console-kill.mjs
Writes evidence/live/console-kill-<timestamp>.json, refreshes the checksums, and ends with PASS or FAIL.
Pays about 23 XLM in all: 1 XLM to create each account, and 0.1 XLM for each payment.
Do not use the payer elsewhere while it runs.

  --dry-run   the same on a pretend ledger, without a key and without a report
`,
  });
  if (report) console.log(`  evidence/SHA256SUMS written (${writeSums().length} files)`);
}
