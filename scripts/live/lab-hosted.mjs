// Records one live run of the hosted Lab, and looks each of its payments up on Horizon.
// Command: node scripts/live/lab-hosted.mjs https://payonce-lemon.vercel.app
// Proves: One live run of the hosted Lab: PayOnce paid each of the five recipients exactly once while replies were being lost; every payment looked up on Horizon; pass rules in docs/DEPLOY.md, section 7.
//
// It needs no key: the server pays, from its own testnet accounts. It presses the Lab's button once.

import { mkdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { HORIZON_URL, getJson, transfersOf, units } from "../../chaos/audit/audit.mjs";
import { headerLines, makeHeader, scriptHeader } from "../../chaos/header.mjs";
import { assertNoSecret, plain } from "../../chaos/secrets.mjs";

const NAME = "lab-hosted";
const HASH = /^[0-9a-f]{64}$/;

/** The Lab's answer, one JSON object per line. A last line that was cut off is left out: the run has no end then. */
export function readEvents(text) {
  return text.split("\n").filter((l) => l.trim()).flatMap((line, i, all) => {
    try {
      return [JSON.parse(line)];
    } catch (e) {
      if (i === all.length - 1) return [];
      throw e;
    }
  });
}

/** Applies the pass rules of docs/DEPLOY.md, section 7, and compares the Lab's hashes with Horizon. */
export async function judge(events, { horizonUrl = HORIZON_URL, get = getJson, say = () => {} } = {}) {
  const data = { checks: [], observations: {}, transactions: [], horizonReads: [] };
  const check = (label, ok, detail) => {
    data.checks.push({ label, ok: Boolean(ok), ...(!ok && detail !== undefined && { detail }) });
    say(`  ${ok ? "ok  " : "FAIL"} ${label}`);
  };
  const [start, count] = ["start", "count"].map((type) => events.find((e) => e.type === type));
  check("the run came to its end and was counted in time", events.at(-1)?.type === "end" && count?.outOfTime === false, { last: events.at(-1)?.type ?? null });
  if (!start || !count) return data;
  const { naive, payonce } = count.senders;
  check("PayOnce: 5 paid once, 0 more than once, 0 missing", payonce.paidOnce === 5 && payonce.paidMoreThanOnce === 0 && payonce.missing === 0, payonce);
  const wrong = [];
  for (const row of count.recipients) {
    for (const sender of ["naive", "payonce"]) {
      for (const hash of row[sender]) {
        if (!HASH.test(hash)) throw new Error("the Lab gave a transaction without a hash");
        const [o, ...more] = (await get(`${horizonUrl}/transactions/${hash}/operations?join=transactions`))?._embedded?.records ?? [];
        const paid = o?.transaction_successful ? transfersOf(o, start.payers[sender]) : [];
        if (more.length || paid.length !== 1 || paid[0].recipient !== row.recipient || paid[0].units !== units(start.amount) || paid[0].asset !== "native") wrong.push(hash);
        const { ledger = null, fee_charged } = o?.transaction ?? {};
        data.transactions.push({ hash, ledger, status: "SUCCESS", sender, recipient: row.recipient, link: `https://stellar.expert/explorer/testnet/tx/${hash}` });
        if (fee_charged !== undefined) data.horizonReads.push({ transaction: hash, response: { ledger, successful: o.transaction_successful, fee_charged } });
      }
    }
  }
  const once = count.recipients.filter((r) => r.payonce.length === 1).length;
  check("the list of transactions fits the Lab's own count", once === payonce.paidOnce && count.recipients.filter((r) => r.naive.length > 1).length === naive.paidMoreThanOnce, { once });
  check(`Horizon shows each of the ${data.transactions.length} payments: sender, recipient and amount`, wrong.length === 0 && data.transactions.length > 0, { wrong });
  data.observations = {
    runId: start.runId, startedAt: start.startedAt, amount: start.amount, lostRepliesPercent: start.lostReplies, receiptContract: start.receiptContract, payers: start.payers,
    countedAtLedger: count.ledger, senders: count.senders, failedOnLedger: count.failed,
    "naive sender (no rule, it may be 0)": `${naive.paidMoreThanOnce} of ${naive.expected} paid more than once`,
  };
  return data;
}

async function main() {
  const [address, ...rest] = process.argv.slice(2);
  if (!address || rest.length || !URL.canParse(address) || !address.startsWith("https://")) {
    console.error(`usage: node scripts/live/${NAME}.mjs https://YOUR-PROJECT.vercel.app`);
    process.exitCode = 2;
    return;
  }
  const site = new URL(address).origin;
  const say = (line) => {
    assertNoSecret(line);
    console.log(plain(line));
  };
  const startedAt = new Date().toISOString();
  const own = scriptHeader(fileURLToPath(import.meta.url));
  const header = makeHeader({ date: startedAt, command: `node scripts/live/${NAME}.mjs ${site}`, proves: own.proves });
  headerLines(header).forEach(say);
  say("asking the Lab for one live run; this takes two to five minutes");
  let text = "";
  let error = null;
  const began = Date.now();
  try {
    const res = await fetch(`${site}/api/lab/run/`, { method: "POST", headers: { "x-payonce-lab": "1" }, signal: AbortSignal.timeout(330_000) });
    if (!res.ok || !res.body) throw new Error(`the site answered with status ${res.status}`);
    const decoder = new TextDecoder();
    for await (const chunk of res.body) text += decoder.decode(chunk, { stream: true }); // what arrived is kept if it breaks off
  } catch (e) {
    error = `${e.name}: ${e.message}`;
  }
  const seconds = Math.round((Date.now() - began) / 1000);
  let events = [];
  let data = { checks: [], observations: {}, transactions: [], horizonReads: [] };
  try {
    events = readEvents(text);
    if (!events.length) throw new Error(error ?? "the Lab gave no answer");
    if (events[0].type === "replay") {
      say(`No live run was made (${events[0].why}): ${events[0].message}`);
      say("Nothing was recorded. See the table in docs/DEPLOY.md, section 7.");
      process.exitCode = 2;
      return;
    }
    data = await judge(events, { say });
  } catch (e) {
    error ??= `${e.name}: ${e.message}`;
  }
  if (error) say(`  error: ${error}`);
  const passed = !error && data.checks.length > 0 && data.checks.every((c) => c.ok);
  const result = passed ? "PASS" : "FAIL";
  const out = `${JSON.stringify({ header, script: NAME, result, site, seconds, ...data, error, startedAt, finishedAt: new Date().toISOString(), events }, null, 2)}\n`;
  assertNoSecret(out);
  const dir = new URL("../../evidence/live/", import.meta.url);
  mkdirSync(dir, { recursive: true });
  const file = new URL(`${NAME}-${startedAt.replace(/[:.]/g, "-")}.json`, dir);
  writeFileSync(file, out, { flag: "wx" });
  if (data.observations.senders) say(`  naive sender: ${data.observations["naive sender (no rule, it may be 0)"]}; ${seconds} s; ledger ${data.observations.countedAtLedger}`);
  say(`  report: ${fileURLToPath(file)}`);
  say(`${result} ${NAME}`);
  process.exitCode = passed ? 0 : 1;
}

if (import.meta.main) await main();
