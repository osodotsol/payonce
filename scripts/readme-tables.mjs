// Makes the generated parts of README.md, docs/CLAIMS.md and docs/SECURITY-LAB.md from files: figures from evidence/,
// attacks from the list the tests use.
// Command: npm run stats
// Proves: no figure in these tables was typed; each row is read from the file it links to.

import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { ATTACKS, TYPES } from "../packages/payonce/test/support/test-types.mjs";

const TESTS = "packages/payonce/test";
const table = (head, rows) => [head, head.map(() => "---"), ...rows].map((r) => `| ${r.join(" | ")} |`).join("\n");
const n = (x) => Number(x).toLocaleString("en-US");
const day = (iso) => `${Number(iso.slice(8, 10))} ${["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][Number(iso.slice(5, 7)) - 1]}`;
const link = (text, file) => `[${text}](evidence/${file})`;
const txLink = (hash, text = `${hash.slice(0, 8)}…`) => `[${text}](https://stellar.expert/explorer/testnet/tx/${hash})`;

/** The newest report of one live script that passed. */
function live(root, script) {
  const files = readdirSync(join(root, "live")).filter((f) => f.startsWith(`${script}-2`) && f.endsWith(".json")).sort().reverse();
  for (const f of files) {
    const data = JSON.parse(readFileSync(join(root, "live", f), "utf8"));
    if (data.result === "PASS") return { file: `live/${f}`, date: day(data.startedAt), seen: data.observations };
  }
  throw new Error(`evidence/live/ has no ${script} run that passed`);
}

/** The same, or null if none has passed yet. */
function liveIfAny(root, script) {
  try {
    return live(root, script);
  } catch {
    return null;
  }
}

function chaos(root, folder) {
  return readdirSync(join(root, folder)).filter((f) => /^chaos-.*\.json$/.test(f) && !f.endsWith(".manifest.json")).sort()
    .map((f) => ({ file: `${folder}/${f.replace(/\.json$/, ".md")}`, data: JSON.parse(readFileSync(join(root, folder, f), "utf8")) }))
    .filter(({ data }) => data.result === "PASS" && !data.dryRun);
}
const runs = (data, keep) => data.scenarios.flatMap((s) => s.runs.filter((r) => keep(s.id, r)));
const sum = (list, field) => list.reduce((total, r) => total + r.audit[field], 0);
const payonce = (_id, r) => r.sender !== "naive" && r.protected;
const naiveRuns = (_id, r) => r.sender === "naive";
const twice = (list) => `${n(sum(list, "paidMoreThanOnce"))} of ${n(sum(list, "expected"))}`;
const kills = (list) => list.reduce((total, r) => total + r.crashes, 0);
const once = (payments) => `${payments.filter((p) => p.timesPaid === 1).length} of ${payments.length} paid once`;

/** The one table of receipts. `root` is the evidence folder. */
export function receiptsTable(root) {
  const rows = [];
  const row = (what, shows, date, proof) => rows.push([what, shows, `testnet, recorded ${date}`, proof]);
  const counts = (list) => `${n(sum(list, "paidMoreThanOnce"))} of ${n(sum(list, "expected"))} paid more than once, ${n(sum(list, "missing"))} missing`;

  const full = chaos(root, "reports").at(-1);
  const others = [...chaos(root, "reports").slice(0, -1).map((r) => ["Quick run", r]), ...chaos(root, "demo").map((r, i, all) => [i === all.length - 1 && isFinal(r.data) ? "Demo run on the final code" : "Demo run", r])];
  const date = day(full.data.startedAt);
  const kept = runs(full.data, payonce);
  row(`**PayOnce, full chaos run:** lost replies, false replies, slow servers, ${sum(kept.map((r) => ({ audit: r })), "crashes")} process kills, two workers`, `**${counts(kept)}**`, date, link("report", full.file));
  row("Naive sender, same run and faults", counts(runs(full.data, (_id, r) => r.sender === "naive")), date, link("report", full.file));
  row("Two servers with separate stores (S5b): PayOnce in receipt mode, then naive", [payonce, (_id, r) => r.sender === "naive"].map((who) => counts(runs(full.data, (id, r) => id === "S5b" && who(id, r)))).join("; naive: "), date, link("report", full.file));
  row("**Known limit (S5c):** the same in classic mode, which does not protect this", `${counts(runs(full.data, (id, r) => id === "S5c" && r.sender === "classic"))}`, date, link("report", full.file));
  for (const [name, { file, data }] of others) row(`${name}: PayOnce, then naive`, `${counts(runs(data, payonce))}; naive: ${counts(runs(data, (_id, r) => r.sender === "naive"))}`, day(data.startedAt), link("report", file));

  const spike = readFileSync(join(root, "spike-2026-12-23.md"), "utf8");
  const statuses = /send statuses ([A-Z_, ]+)/.exec(spike)[1].split(",").map((s) => s.trim());
  row(`One signed payment sent ${statuses.length} times`, `Paid once, although ${statuses.filter((s) => s === "TRY_AGAIN_LATER").length} of ${statuses.length} replies were \`TRY_AGAIN_LATER\``, day("2026-12-23"), link("spike", "spike-2026-12-23.md"));

  const crash = live(root, "crash-recovery");
  row(`Process killed at a named point inside a payment, ${crash.seen.cases.length} times`, once(crash.seen["payments counted on Horizon"]), crash.date, link("record", crash.file));
  const kill = live(root, "console-kill");
  const after = kill.seen["Horizon after paying the same list again"];
  row("Payout app killed between two payments and started again, then the same list paid again", `${after.paidOnce} of ${after.expected} paid once`, kill.date, link("record", kill.file));
  const token = liveIfAny(root, "token-kill");
  if (token) {
    const t = token.seen["Horizon after paying the same list again"];
    row("The same kill, paid in TUSD, a USDC-style test token we issued", `${t.paidOnce} of ${t.expected} paid once, ${token.seen["receipts in the contract"].length} receipts`, token.date, link("record", token.file));
  }
  const ownRun = liveIfAny(root, "console-testnet");
  if (ownRun) {
    const t = ownRun.seen["Horizon after paying the same list again"];
    row("Our own run of `npm run console:testnet`: the console killed in the middle of the list, then the same list paid again", `${t.paidOnce} of ${t.expected} paid once`, ownRun.date, link("record", ownRun.file));
  }
  const proxy = live(root, "proxy-faults");
  row("Lost replies, 503 errors and false replies", once(proxy.seen["payments counted on Horizon"]), proxy.date, link("record", proxy.file));
  const expiry = live(root, "expiry");
  row("First transaction expired, a new one was built", once(expiry.seen["payments counted on Horizon"]), expiry.date, link("record", expiry.file));
  const race = live(root, "race-receipt");
  row("Two servers race; the contract blocks the duplicate", `${once(race.seen["payments counted on Horizon"])}. The blocked one moved no money and cost ${n(race.seen["the blocked duplicate"].feeCharged)} stroops`, race.date, link("record", race.file));
  const mcp = live(root, "mcp-agent");
  const answers = mcp.seen["answers of the server"];
  const same = answers.filter((a) => a.tool === "payonce_pay" && a.toolCallId === answers[0].toolCallId);
  row(`An agent's tool call sent ${same.length} times through an MCP client, once after a restart`, `${mcp.seen["payments counted on Horizon"][0].timesPaid} payment`, mcp.date, link("record", mcp.file));
  const lab = live(root, "lab-hosted");
  const { payonce: ours, naive } = lab.seen.senders;
  row(`One run of the hosted Lab, ${lab.seen.lostRepliesPercent}% of send replies lost`, `PayOnce ${ours.paidOnce} of ${ours.expected} paid once; naive: ${naive.paidMoreThanOnce} of ${naive.expected} paid more than once`, lab.date, link("record", lab.file));
  const check = live(root, "check-account");
  row("Account check, from public history alone", `Found ${check.seen.totals.strong} of the ${check.seen["totals in the report"].moreThanOnce} repeats in the full run`, check.date, link("record", check.file));

  const fee = (sender) => {
    const fees = runs(full.data, (_id, r) => r.sender === sender).flatMap((r) => r.transactions).filter((t) => t.outcome.startsWith("paid") && t.feeCharged).map((t) => Number(t.feeCharged));
    const [low, high] = [Math.min(...fees), Math.max(...fees)];
    return low === high ? n(low) : `${n(low)} to ${n(high)}`;
  };
  row("Network fee of one payment", `${fee("receipt")} stroops in receipt mode, ${fee("classic")} in classic mode`, date, link("report", full.file));
  return table(["What we did", "What the ledger shows", "Where", "Proof"], rows);
}

/** The newest recorded output of one npm script, if it passed and `has` is in it. */
function recorded(root, script, has) {
  const dir = join(root, "runs");
  const files = (existsSync(dir) ? readdirSync(dir) : []).filter((f) => f.endsWith(`Z-${script}.txt`)).sort().reverse();
  for (const f of files) {
    const text = readFileSync(join(dir, f), "utf8");
    if (/^exit code: 0$/m.test(text) && has.test(text)) return { file: `runs/${f}`, text, commit: /^commit: (\w{7})/m.exec(text)[1] };
  }
  return null;
}

/** How many tests passed, by type, from the newest recorded runs of `npm test` and `npm run test:contract`. */
export function testsTable(root) {
  const ts = recorded(root, "test", /^type unit: /m);
  const rust = recorded(root, "test-contract", /^test result: ok\. [1-9]/m);
  if (!ts || !rust) throw new Error("evidence/runs/ has no recorded passing run of test and test:contract with counts by type");
  const passed = Object.keys(TYPES).map((type) => {
    const [, ok, all] = new RegExp(`^type ${type}: (\\d+) passed of (\\d+)$`, "m").exec(ts.text) ?? [];
    if (!ok || ok !== all) throw new Error(`${ts.file} does not show that every ${type} test passed`);
    return Number(ok);
  });
  const total = Number(/^\s*Tests\s+(\d+) passed \(\d+\)$/m.exec(ts.text)?.[1]);
  if (passed.reduce((a, b) => a + b, 0) !== total) throw new Error(`the types in ${ts.file} do not add up to its total`);
  const cargo = [...rust.text.matchAll(/^test result: ok\. (\d+) passed/gm)].reduce((sum, m) => sum + Number(m[1]), 0);
  const rows = Object.values(TYPES).map((label, i) => [label, n(passed[i]), "`npm test`"]);
  rows.splice(1, 0, ["Contract: Rust tests of the receipt contract", n(cargo), "`npm run test:contract`"]);
  rows.push(["**All**", `**${n(total + cargo)}**`, ""]);
  return `${table(["Type", "Passed", "Command"], rows)}\n\nFrom the recorded outputs of [\`npm test\`](evidence/${ts.file}) and [\`npm run test:contract\`](evidence/${rust.file}), commit \`${ts.commit}\`. Every test counts once.`;
}

/** How many tests the newest recorded runs passed, TypeScript and Rust together, with the file of the first. */
function testCount(root) {
  const text = testsTable(root);
  return { total: /\*\*All\*\* \| \*\*([\d,]+)\*\*/.exec(text)[1], file: /evidence\/(runs\/\S+?-test\.txt)/.exec(text)[1] };
}

/** The badges. Each one links to what proves it. */
export function badges(root) {
  const { total, file } = testCount(root);
  const contract = live(root, "lab-hosted").seen.receiptContract;
  return [
    "[![CI](https://github.com/osodotsol/payonce/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/osodotsol/payonce/actions/workflows/ci.yml)",
    `[![Tests: ${total} passed](https://img.shields.io/badge/tests-${encodeURIComponent(total)}%20passed-brightgreen)](evidence/${file})`,
    "[![MIT License](https://img.shields.io/badge/license-MIT-blue)](LICENSE)",
    `[![Network: Stellar testnet](https://img.shields.io/badge/network-Stellar%20testnet-lightgrey)](https://stellar.expert/explorer/testnet/contract/${contract})`,
  ].join("\n");
}

/** The library changed last on 30 Dec (F-66, F-67). Runs before this used classic transactions without a memo. */
const LAST_CHANGE = "2026-12-30T01:00:00Z";
const isFinal = (data) => data.startedAt >= LAST_CHANGE;

/** The newest demo run, and whether it ran on the library as it is now. */
function finalDemo(root) {
  const { file, data } = chaos(root, "demo").at(-1);
  const kept = runs(data, payonce);
  const naive = data.scenarios.map((s) => `${twice(runs(data, (id, r) => id === s.id && naiveRuns(id, r)))} in ${s.id}`).join(", ");
  return { file, final: isFinal(data), date: `${day(data.startedAt)} ${data.startedAt.slice(0, 4)}`, result: data.result, ours: `${n(sum(kept, "paidMoreThanOnce"))} of ${n(sum(kept, "expected"))} paid more than once, ${n(sum(kept, "missing"))} missing`, naive };
}

/** The same in a sentence, for JUDGES.md. */
export function demoLine(root) {
  const d = finalDemo(root);
  return `**${d.final ? "The demo on the final code" : "The newest demo"}, ${d.date}: ${d.result}.** PayOnce: ${d.ours}. The naive sender paid more than once: ${d.naive}. [Report](evidence/${d.file}).`;
}

/** The headline figures. */
export function soFarTable(root) {
  const { file, data } = chaos(root, "reports").at(-1);
  const kept = runs(data, payonce);
  const crash = live(root, "crash-recovery");
  const kill = live(root, "console-kill");
  const token = live(root, "token-kill");
  const { total, file: tests } = testCount(root);
  const demo = finalDemo(root);
  const rows = [
    ["Payments PayOnce made while we broke things on purpose", `**${n(sum(kept, "expected"))}: ${n(sum(kept, "paidMoreThanOnce"))} paid twice, ${n(sum(kept, "missing"))} missing**`, link(`full run, ${day(data.startedAt)}`, file)],
    ["The same faults, with our deliberately naive sender", `${twice(runs(data, naiveRuns))} paid more than once`, link("same run", file)],
    ["Programs killed on purpose, PayOnce side", `${kills(kept)} in the full run, ${crash.seen.cases.length} inside a single payment, ${[kill, token].filter((k) => k.seen["at the kill"].exit.signal).length} in a payout app. Everybody was paid once`, `${link("full run", file)}, ${link("inside a payment", crash.file)}, ${link("payout app", kill.file)}, ${link("payout app, issued token", token.file)}`],
    [`${demo.final ? "The demo on the final code" : "The newest demo"} (\`npm run demo\`)`, `${demo.result}. PayOnce: ${demo.ours}. Naive sender: ${demo.naive} paid more than once`, link(`demo, ${demo.date}`, demo.file)],
    ["Tests that pass", total, link("recorded output", tests)],
    ["Network", "Stellar testnet", "[contract](https://stellar.expert/explorer/testnet/contract/" + live(root, "lab-hosted").seen.receiptContract + ")"],
  ];
  return table(["What", "Result", "Proof"], rows);
}

const clock = (unix) => new Date(unix * 1000).toISOString().slice(11, 19);

/** The console kill, told once in a sentence and once step by step. */
export function killProof(root) {
  const { file, seen } = live(root, "console-kill");
  const data = JSON.parse(readFileSync(join(root, file), "utf8"));
  const [before, after, again] = ["Horizon before the restart", "Horizon after the restart", "Horizon after paying the same list again"].map((k) => seen[k]);
  // When ledgers closed, where the RPC server said so during the run.
  const closed = new Map(data.rpcCalls.map((c) => c.response?.result ?? {}).map((r) => [r.latestLedger ?? r.sequence, r.latestLedgerCloseTime ?? r.closeTime]).filter(([, t]) => t));
  const at = (ledger) => (closed.has(ledger) ? `${ledger}, ${clock(Number(closed.get(ledger)))}` : `${ledger}`);
  const mine = new Set(seen["per recipient"].flatMap((r) => r.hashes));
  const paid = data.transactions.filter((t) => mine.has(t.hash)).sort((a, b) => a.ledger - b.ledger);
  const setup = data.transactions.filter((t) => !mine.has(t.hash));
  const [early, late] = [paid.filter((t) => t.ledger <= before.atLedger), paid.filter((t) => t.ledger > before.atLedger)];
  const { states, exit } = seen["at the kill"];
  if (early.length !== before.paidOnce || paid.length !== after.paidOnce || states.CONFIRMED + states.INTENT_SAVED !== before.expected) throw new Error(`${file} does not add up`);
  const [start, end] = [data.startedAt, data.finishedAt].map((t) => t.slice(11, 16));
  const rows = [
    ["The accounts of the recipients are created", at(setup[0].ledger), txLink(setup[0].hash)],
    [`The app saves all ${before.expected} payments, then pays the first ${early.length}`, `${at(early[0].ledger)} to ${at(early.at(-1).ledger)}`, early.map((t, i) => txLink(t.hash, String(i + 1))).join(" · ")],
    [`**The app is killed** (\`${exit.signal}\`). Its own file says ${states.CONFIRMED} paid, ${states.INTENT_SAVED} only saved`, `before ${at(before.atLedger)}`, link("record", file)],
    [`The public ledger is counted: ${before.paidOnce} of ${before.expected} paid`, at(before.atLedger), link("record", file)],
    [`The app is started again. It goes on by itself and pays the other ${late.length}`, `${at(late[0].ledger)} to ${at(late.at(-1).ledger)}`, late.map((t, i) => txLink(t.hash, String(early.length + i + 1))).join(" · ")],
    [`**Counted again: ${after.paidOnce} of ${after.expected} paid once, ${after.paidMoreThanOnce} twice, ${after.missing} missing**`, at(after.atLedger), link("record", file)],
    [`The whole list is sent a second time. Still ${again.paidOnce} of ${again.expected} paid once`, at(again.atLedger), link("record", file)],
  ];
  const story = `On ${day(data.startedAt)} 2026, from ${start} to ${end} UTC, our example payout app had ${before.expected} people to pay on testnet. We killed it after ${early.length}. We started it again. It finished the list, and ${after.paidOnce} of ${after.expected} people were paid once ([record](evidence/${file})).`;
  return `${story}\n\n${table(["Step", "Ledger, and time (UTC) where recorded", "Proof"], rows)}`;
}

/** The payout in an issued token, in one paragraph. */
export function tokenLine(root) {
  const { file, seen } = live(root, "token-kill");
  const [before, after, again] = ["Horizon before the restart", "Horizon after the restart", "Horizon after paying the same list again"].map((k) => seen[k]);
  const { token, "at the kill": kill, "receipts in the contract": receipts } = seen;
  const counts = (h) => [h.paidOnce, h.paidMoreThanOnce, h.missing].join();
  if (!kill.exit.signal || counts(after) !== counts(again) || receipts.some((r) => !r.receipt)) throw new Error(`${file} does not say what the README says`);
  const at = JSON.parse(readFileSync(join(root, file), "utf8")).startedAt;
  return `**The same kill, paid in an issued token.** On ${day(at)} ${at.slice(0, 4)}, ${at.slice(11, 16)} UTC, the app paid ${after.expected} people on testnet in ${token.asset.split(":")[0]}, a USDC-style test token we issued ([its contract](https://stellar.expert/explorer/testnet/contract/${token.contract})). We killed it when ${before.paidOnce} of ${before.expected} were paid, and started it again. Horizon shows ${after.paidOnce} of ${after.expected} paid once, ${after.paidMoreThanOnce} twice, ${after.missing} missing. Sending the whole list again changed nothing, and the receipt contract holds ${receipts.length} receipts (${link("record", file)}, check: \`counts live/token-kill\`).`;
}

/** The read-only count on mainnet, for docs/market-evidence.md. Never a rate: the sample is of busy accounts, and a repeat can be meant. */
export function scanText(root) {
  const { file, seen } = live(root, "mainnet-scan");
  const { method: m, totals: t } = seen;
  const at = JSON.parse(readFileSync(join(root, file), "utf8")).startedAt;
  return [
    `Run on ${day(at)} ${at.slice(0, 4)}, read-only (${link("report", file)}, totals only). The sample was fixed before the run: ledgers ${m.firstLedger} to ${m.lastLedger}, about one hour, and every account in them that sent at least ${m.minPayments} payments, ${m.sampleSize} accounts at most.`,
    table(["What was counted", "Accounts"], [
      ["Sent a payment in the range", n(t.accountsThatPaid)],
      [`Sent at least ${m.minPayments}, and so were in the sample`, n(t.sampled)],
      [`Have at least one strong possible duplicate in up to ${m.historyHours} hours`, n(t.withStrong)],
      ["Have only weak ones", n(t.onlyWeak)],
      ["Have none", n(t.none)],
      [`History cut off at the limit of ${n(m.maxOperations)} operations, so not all of it was read`, `${n(t.historyCutOff)} of ${n(t.scanned)}`],
    ]),
    `"Strong" means the same recipient, asset and amount, with the same memo or PayOnce receipt key, or within ${m.windowMinutes} minutes.`,
  ].join("\n\n");
}

/** What the runs show, one sentence each, with the data and the line of `npm run verify` that counts it again. */
export function findings(root) {
  const { file, data } = chaos(root, "reports").at(-1);
  const of = (...ids) => ["naive", "payonce"].map((who) => runs(data, (id, r) => ids.includes(id) && (who === "naive" ? naiveRuns(id, r) : payonce(id, r))));
  const report = link("data", file);
  const check = (line) => `check: \`${line}\``;
  const [naiveLost, lost] = of("S1", "S2", "S3");
  const [naiveKilled, killed] = of("S4");
  const [naiveTwo, two] = of("S5b");
  const spike = readFileSync(join(root, "spike-2026-12-23.md"), "utf8");
  const statuses = /send statuses ([A-Z_, ]+)/.exec(spike)[1].split(",").map((s) => s.trim());
  const landed = /\b[0-9a-f]{64}\b/.exec(spike)[0];
  const [crash, race, expiry, mcp, account] = ["crash-recovery", "race-receipt", "expiry", "mcp-agent", "check-account"].map((s) => live(root, s));
  const answers = mcp.seen["answers of the server"].filter((a, _i, all) => a.tool === "payonce_pay" && a.toolCallId === all[0].toolCallId);
  return [
    `**Bad replies do not cause a second payment.** With lost, false and slow replies, PayOnce paid ${twice(lost)} people more than once. The naive sender: ${twice(naiveLost)}. (${report}; ${check("counts chaos S1")}, \`S2\`, \`S3\`)`,
    `**Neither does a crash.** With ${kills(killed)} kills in the middle of its lists, PayOnce paid ${twice(killed)} more than once. The naive sender, killed ${kills(naiveKilled)} times: ${twice(naiveKilled)}. (${report}; ${check("counts chaos S4")})`,
    `**Nor does a crash inside a payment.** We killed the program at ${crash.seen.cases.length} named points, for example after sending and before saving the result: ${once(crash.seen["payments counted on Horizon"])}. (${link("data", crash.file)}; ${check("ledger, live/crash-recovery")})`,
    `**Two servers that do not know each other pay once, in receipt mode.** PayOnce: ${twice(two)} paid more than once. The naive sender: ${twice(naiveTwo)}. (${report}; ${check("counts chaos S5b")})`,
    `**The contract stops the second payment.** The blocked duplicate moved no money and cost ${n(race.seen["the blocked duplicate"].feeCharged)} stroops in fees (1 XLM is 10,000,000 stroops). (${link("data", race.file)}; ${check("ledger, live/race-receipt")})`,
    `**A new transaction is safe once the old one is proven dead.** After the first one expired, ${once(expiry.seen["payments counted on Horizon"])}. (${link("data", expiry.file)}; ${check("ledger, live/expiry")})`,
    `**A reply can say "try later" after the money has moved.** We sent one signed payment ${statuses.length} times. It landed once, and ${statuses.filter((s) => s === "TRY_AGAIN_LATER").length} of the ${statuses.length} replies were \`TRY_AGAIN_LATER\`. (${link("data", "spike-2026-12-23.md")}; check: ${txLink(landed, "the transaction")}, by hand)`,
    `**An AI agent that repeats itself pays once.** The same tool call, sent ${answers.length} times, made ${mcp.seen["payments counted on Horizon"][0].timesPaid} payment. (${link("data", mcp.file)}; ${check("counts live/mcp-agent")})`,
    `**Past double payments can be found from public history alone.** The account check found ${account.seen.totals.strong} of the ${account.seen["totals in the report"].moreThanOnce} repeats that the naive sender made. (${link("data", account.file)}; ${check("counts live/check-account")})`,
  ].map((text, i) => `${i + 1}. ${text}`).join("\n");
}

/** Which assets were really paid. */
function assetLimit(root) {
  const token = liveIfAny(root, "token-kill");
  if (!token && readdirSync(join(root, "live")).some((f) => f.startsWith("token-kill-2"))) return "- **Every recorded payment was in XLM.** Issued assets such as USDC are tested offline. No live run with one has passed yet; what failed is in [evidence/live/](evidence/README.md).";
  if (!token) return "- **Every recorded payment was in XLM.** Issued assets such as USDC are tested offline.";
  return `- **Real USDC has not been paid.** One recorded run used TUSD, a USDC-style test token we issued (${link("record", token.file)}). Every other recorded payment was in XLM.`;
}

/** How far the newest change was tried on testnet: null if no demo has run since, nothing to say once a full run has. */
function memoLimit(root) {
  const demo = finalDemo(root);
  if (!demo.final) return null;
  const { file, data } = chaos(root, "reports").at(-1);
  if (isFinal(data)) return "";
  const classic = runs(chaos(root, "demo").at(-1).data, (id, r) => r.sender === "classic");
  return `- **The full run is older than the newest change.** Since 30 Dec a classic payment carries its key as a memo ([F-66](docs/DECISIONS.md#security-review-29-dec)). On testnet, the ${link(`demo of ${demo.date}`, demo.file)} covers it with ${n(sum(classic, "paidOnce"))} of ${n(sum(classic, "expected"))} classic payments paid once; the ${link(`full run of ${day(data.startedAt)}`, file)} came before it.\n`;
}

/** The measured limits, for the README's list of limits. */
export function limitLine(root) {
  const { file, data } = chaos(root, "reports").at(-1);
  return `- **Classic mode with two separate stores can pay twice.** Measured: ${twice(runs(data, (id, r) => id === "S5c" && r.sender === "classic"))} paid more than once (${link("S5c", file)}, check: \`counts chaos S5c\`).\n${memoLimit(root) ?? "- **The newest change is tested offline only so far.** Since 30 Dec a classic payment carries its key as a memo ([F-66](docs/DECISIONS.md#security-review-29-dec)). The recorded runs are older.\n"}${assetLimit(root)}`;
}

/** What `npm run verify` printed in the newest recorded run that passed. */
export function verifyOutput(root) {
  const run = recorded(root, "verify", /^VERIFY OK$/m);
  if (!run || !/^ok {4}ledger, /m.test(run.text)) throw new Error("evidence/runs/ has no recorded passing run of verify against the ledger");
  const lines = run.text.split("\n");
  const output = lines.slice(lines.findIndex((l) => l.startsWith("ok ")), lines.indexOf("VERIFY OK") + 1);
  return `<details>\n<summary><b>Expected output, every line</b> (from a recorded run)</summary>\n\n\`\`\`text\n${output.join("\n")}\n\`\`\`\n\nCopied from [this recorded run](evidence/${run.file}).\n\n</details>`;
}

/** The attacks in short, for the README. */
export function shortAttacksTable() {
  const name = (test) => /^(?:R\d|F-?\d+)(?=:)/.exec(test)?.[0] ?? test;
  return table(["Attack", "Expected", "Test"], ATTACKS.map((a) => [a.attack, a.expected, `[${[a.test].flat().map((t) => `\`${name(t)}\``).join(", ")}](${TESTS}/${a.file}.test.ts)`]));
}

/** The named attacks: each one is a test that `npm run test:attack` runs. */
export function attacksTable() {
  return table(["Attack", "Expected result", "Test"], ATTACKS.map((a) => [a.attack, a.expected, `[${a.file}.test.ts](${TESTS}/${a.file}.test.ts): ${[a.test].flat().map((t) => `\`${t}\``).join(", ")}`]));
}
