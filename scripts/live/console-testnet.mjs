// Records one run of npm run console:testnet, with the console's process killed in the middle of the list. Our own run,
// on accounts made for it. Pass rules: evidence/PROTOCOL-console-testnet.txt.
// Command: node scripts/live/console-testnet.mjs
// Proves: npm run console:testnet, killed in the middle of 10 payments and started again by itself, pays each recipient exactly once in receipt mode, and pressing Pay all again sends nothing; counted from Horizon. Our own testnet run.
//
// It needs no key: the command makes a payer with Friendbot and keeps its key to itself.

import { spawn } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { Networks, rpc } from "@stellar/stellar-sdk";
import { HORIZON_URL, audit, getJson } from "../../chaos/audit/audit.mjs";
import { RECEIPT_CONTRACT } from "../../chaos/run.mjs";
import { headerLines, makeHeader, scriptHeader } from "../../chaos/header.mjs";
import { assertNoSecret } from "../../chaos/secrets.mjs";
import { parseCsv } from "../../apps/console/lib/csv.mjs";
import { writeSums } from "../evidence-sums.mjs";
import { newReport, passes } from "./lib.mjs";

const NAME = "console-testnet";
const RPC_URL = "https://soroban-testnet.stellar.org";
const KILL_AFTER = 3;
const FINAL = ["CONFIRMED", "NEEDS_ATTENTION", "REFUSED"];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const states = (batch) => batch.rows.reduce((n, r) => ({ ...n, [r.state]: (n[r.state] ?? 0) + 1 }), {});
/** A read that a lost connection must not end. */
async function again(read, tries = 5) {
  for (let i = 1; ; i++) {
    try {
      return await read();
    } catch (e) {
      if (i === tries) throw e;
      await sleep(2000);
    }
  }
}
/** 7 decimals, as Horizon writes an amount. */
const exact = (amount) => { const [whole, part = ""] = amount.split("."); return `${whole}.${part.padEnd(7, "0")}`; };

/**
 * Runs the command, kills the console it starts, and counts. `script` is the command's file; the dry run's prints the same lines.
 * @param {{ report: ReturnType<typeof newReport>, script?: string, env?: Record<string, string>, say: (line: string) => void, watchMs?: number, patienceMs?: number }} ctx
 */
export async function scenario({ report, script = "scripts/console-testnet.mjs", env = {}, say, watchMs = 300, patienceMs = 120 * 60_000 }) {
  const command = spawn(process.execPath, [fileURLToPath(new URL(`../../${script}`, import.meta.url))], { env: { ...process.env, ...env }, stdio: ["ignore", "pipe", "pipe"] });
  const printed = [];
  for (const stream of [command.stdout, command.stderr]) createInterface({ input: stream }).on("line", (line) => printed.push(line));
  const said = (pattern) => printed.map((l) => pattern.exec(l)?.[1]).filter(Boolean);
  const pids = () => said(/^console process: (\d+)$/).map(Number);
  const wait = async (what, look, ms = patienceMs) => {
    for (const end = Date.now() + ms; ; await sleep(watchMs)) {
      const found = await look();
      if (found) return found;
      if (command.exitCode !== null) throw new Error(`the command ended by itself: ${printed.slice(-3).join(" / ")}`);
      if (Date.now() > end) throw new Error(`waited too long until ${what}`);
    }
  };

  try {
    let url;
    const read = () => fetch(`${url}batch`, { signal: AbortSignal.timeout(10_000) }).then((r) => r.json()).catch(() => null);
    const until = (what, done, ms) => wait(what, async () => { const seen = await read(); return seen && done(seen) ? seen : null; }, ms);
    const post = async (path, body) => {
      const res = await fetch(url + path, { method: "POST", headers: { "x-payout-console": "1" }, body });
      if (!res.ok) throw new Error(`the console answered ${res.status} to ${path}: ${await res.text()}`);
    };
    // Written down before anything can go wrong with the console.
    const payer = await wait("the console names its payer", () => said(/^payer made: (G[A-Z2-7]{55})$/)[0]);
    report.data.payer = payer;
    // Named before the payer is made.
    const world = said(/^pretend ledger: (\S+)$/)[0];
    const horizonUrl = world ?? HORIZON_URL;
    const server = new rpc.Server(world ?? RPC_URL, { allowHttp: Boolean(world) });
    const latest = async () => (await again(() => server.getLatestLedger())).sequence;
    report.observe("label", "our own testnet run, on accounts made for it");
    const setup = await wait("the accounts are made", () => said(/^accounts of \d+ people created: ([0-9a-f]{64})$/)[0]);
    report.transaction(setup, (await again(() => server.getTransaction(setup))).ledger, "SUCCESS");
    url = `${await wait("the console started", () => said(/^payout console: (http:\/\/\S+)/)[0])}/api/`;
    const csv = readFileSync(said(/^payout list to load: (.+)$/)[0], "utf8");
    const people = parseCsv(csv).slice(1).map(({ fields: [id, name, address, amount] }) => ({ id, name, address, amount }));
    const count = people.length;
    const { mode, receiptContract } = await until("the console answers", () => true, Math.min(patienceMs, 60_000));
    say(`  ..   payer ${payer}, ${mode} mode, ${count} people, console PID ${pids()[0]}`);
    report.data.receiptContract = receiptContract;
    report.observe("mode", mode);

    const manifest = {
      runId: NAME, network: "testnet", payers: [payer], complete: true,
      ...(mode === "receipt" && { keyNamespace: `${Networks.TESTNET}|payout-console`, receiptContract }),
      expected: people.map((p) => ({ businessKey: p.id, recipient: p.address, amount: exact(p.amount), asset: "native", mode })),
    };
    const countPayments = async (when) => {
      const target = (await latest()) + 2;
      await wait(`Horizon shows ledger ${target}`, async () => (await getJson(horizonUrl))?.history_latest_ledger >= target);
      const result = await audit(manifest, { horizonUrl });
      const { expected, paidOnce, paidMoreThanOnce, missing, unexpected, failedTransactions } = result.summary;
      report.observe(`Horizon ${when}`, { atLedger: target, expected, paidOnce, paidMoreThanOnce, missing, unexpected, failedTransactions });
      say(`  ..   Horizon ${when}: ${paidOnce} of ${expected} paid once, ${paidMoreThanOnce} more than once, ${missing} not paid`);
      return result;
    };

    // 2 and 3. Pay, and kill the console in the middle.
    await post("batch", csv);
    await post("pay");
    const atKill = await until("some rows are paid", (b) => b.rows.filter((r) => r.state === "CONFIRMED").length >= KILL_AFTER && !b.finished);
    const [pid] = pids();
    process.kill(pid, "SIGKILL");
    const killedAt = Date.now();
    const killLedger = await latest();
    report.observe("at the kill", { pid, ledger: killLedger, states: states(atKill) });
    say(`  ..   killed PID ${pid} at ledger ${killLedger}; its last answer: ${JSON.stringify(states(atKill))}`);

    // 4. The command starts it again. Nobody presses anything.
    const second = await wait("another console was started", () => pids()[1]);
    const back = await until("the new console answers", () => true);
    say(`  ..   PID ${second} says: ${back.banner}`);
    const end = await until("the list is finished", (b) => b.rows.length > 0 && b.rows.every((r) => FINAL.includes(r.state)) && !b.running && b.summary.counted?.state !== "reading");
    report.observe("after the restart", { pid: second, banner: back.banner, states: states(end), summary: end.summary, secondsFromKillToFinished: Math.round((Date.now() - killedAt) / 1000) });
    const after = await countPayments("after the restart");
    const early = after.rows.map((r) => r.payments.filter((p) => p.ledger <= killLedger).length);
    const before = { atLedger: killLedger, expected: count, paidOnce: early.filter((n) => n === 1).length, paidMoreThanOnce: early.filter((n) => n > 1).length, missing: early.filter((n) => n === 0).length };
    report.observe("Horizon before the restart", before);
    report.check("R1: the console was killed, and in the middle of the list", second !== pid && before.paidOnce >= 1 && before.paidOnce < count && before.paidMoreThanOnce === 0, before);
    report.check("R2: another process finished the list by itself, every row CONFIRMED", end.rows.length === count && end.rows.every((r) => r.state === "CONFIRMED"), states(end));
    const once = (r) => r.summary.paidOnce === count && r.summary.paidMoreThanOnce === 0 && r.summary.missing === 0;
    report.check(`R3: Horizon shows each of the ${count} recipients paid exactly once`, once(after), after.summary);

    // 5. The button once more, then the same file and the button.
    const repeats = [];
    for (const reload of [false, true]) {
      if (reload) {
        await post("batch", csv);
        repeats.push((await read())?.banner);
      }
      await post("pay");
      repeats.push((await until("the repeat is finished", (b) => b.started && !b.running && b.summary.counted?.state !== "reading")).banner);
    }
    report.observe("what the console said to the repeats", repeats);
    const last = await countPayments("after paying the same list again");
    report.check("R4: pressing Pay all again, and loading the same file again, changed nothing on Horizon", once(last) && last.summary.failedTransactions === after.summary.failedTransactions, last.summary);
    report.check("R5: the payer made no other payment", last.unexpected.length === 0, last.unexpected);

    const rows = last.rows.map((row, i) => {
      const shown = end.rows.find((r) => r.id === row.businessKey);
      return { id: row.businessKey, asset: "native", key: row.onChainKey, recipient: row.recipient, amount: exact(people[i].amount), timesPaid: row.timesPaid, hashes: row.payments.map((p) => p.hash), consoleSays: { state: shown?.state, txHash: shown?.evidence?.txHash } };
    });
    report.observe("per recipient", rows);
    report.check("R6: the console reports the transactions that Horizon shows", rows.every((r) => r.hashes.length === 1 && r.hashes[0] === r.consoleSays.txHash), rows.filter((r) => r.hashes[0] !== r.consoleSays.txHash));
    const { paidOnce, paidTwice, missing, counted } = end.summary;
    const nothing = `${count} already paid. 0 sent. 0 XLM moved.`;
    report.check("R7: the console's summary says what Horizon says, and that the repeats sent nothing", paidOnce === count && paidTwice === 0 && missing === 0 && counted?.state === "done" && repeats.every((r) => r === nothing), { summary: end.summary, repeats });
    for (const p of last.rows.flatMap((r) => r.payments)) report.transaction(p.hash, p.ledger, "SUCCESS");
    for (const f of last.failed) report.transaction(f.hash, f.ledger, "FAILED");
  } finally {
    // The command first, so that it does not start another console.
    command.kill("SIGKILL");
    for (const pid of pids()) {
      try {
        process.kill(pid, "SIGKILL");
      } catch {
        // Gone already.
      }
    }
    report.observe("what the command printed", printed);
  }
}

async function main() {
  const dryRun = process.argv.includes("--dry-run");
  const say = (line) => {
    assertNoSecret(line);
    console.log(line);
  };
  const report = newReport(NAME, say);
  const startedAt = new Date().toISOString();
  const { proves, command } = scriptHeader(fileURLToPath(import.meta.url));
  const header = makeHeader({ date: startedAt, command, proves });
  if (!dryRun) headerLines(header).forEach(say);
  let error = null;
  try {
    await scenario({ report, say, ...(dryRun && { script: "scripts/console-dry-run.mjs", env: { DRY_PEOPLE: "10", DRY_LEDGER_MS: "500", DRY_RECEIPT_CONTRACT: RECEIPT_CONTRACT } }) });
  } catch (e) {
    error = `${e.name}: ${e.message}`;
    say(`  error: ${error}`);
  }
  const passed = passes(report.data, error);
  process.exitCode = passed ? 0 : 1;
  if (dryRun) return say(`${passed ? "PASS" : "FAIL"} ${NAME}, DRY RUN: this proves nothing about testnet, and no report was written`);
  report.data.result = passed ? "PASS" : "FAIL";
  const text = `${JSON.stringify({ header, ...report.data, error, network: Networks.TESTNET, startedAt, finishedAt: new Date().toISOString(), rpcCalls: [] }, null, 2)}\n`;
  assertNoSecret(text);
  const dir = new URL("../../evidence/live/", import.meta.url);
  mkdirSync(dir, { recursive: true });
  const file = new URL(`${NAME}-${startedAt.replace(/[:.]/g, "-")}.json`, dir);
  writeFileSync(file, text, { flag: "wx" });
  say(`  report: ${fileURLToPath(file)}`);
  say(`${report.data.result} ${NAME}`);
  say(`  evidence/SHA256SUMS written (${writeSums().length} files)`);
}

if (import.meta.main) await main();
