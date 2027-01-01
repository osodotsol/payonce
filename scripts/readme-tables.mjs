// Makes the generated parts of README.md, JUDGES.md, hackathon.md, docs/CLAIMS.md and docs/SECURITY-LAB.md from files: figures from evidence/,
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
const fullDay = (iso) => `${day(iso)} ${iso.slice(0, 4)}`;
const SITE = "https://payonce-lemon.vercel.app";
const page = (text, path) => `[${text}](${SITE}/${path})`;
const txLink = (hash, text = `${hash.slice(0, 8)}…`) => `[${text}](https://stellar.expert/explorer/testnet/tx/${hash})`;

/** The newest report of one live script that passed. */
function live(root, script) {
  const files = readdirSync(join(root, "live")).filter((f) => f.startsWith(`${script}-2`) && f.endsWith(".json")).sort().reverse();
  for (const f of files) {
    const data = JSON.parse(readFileSync(join(root, "live", f), "utf8"));
    if (data.result === "PASS") return { file: `live/${f}`, date: day(data.startedAt), at: data.startedAt, seen: data.observations };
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
  const total = /\*\*All\*\* \| \*\*([\d,]+)\*\*/.exec(text)[1];
  const rust = Number(/^\| Contract: [^|]+\| ([\d,]+) /m.exec(text)[1].replace(",", ""));
  return { total, rust, ts: Number(total.replace(",", "")) - rust, file: /evidence\/(runs\/\S+?-test\.txt)/.exec(text)[1], rustFile: /evidence\/(runs\/\S+?-test-contract\.txt)/.exec(text)[1] };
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

/** A scenario of a chaos run in plain words, for readers who have not met its code. */
function plainly(s) {
  const lost = s.rules?.["*"]?.dropReply;
  if (s.id === "S1" && lost) return `with ${lost}% of replies lost`;
  if (s.id === "S5b") return "with two servers and separate lists";
  return `with ${s.title}`;
}

/** The newest demo run, and whether it ran on the library as it is now. */
function finalDemo(root) {
  const { file, data } = chaos(root, "demo").at(-1);
  const kept = runs(data, payonce);
  const naive = data.scenarios.map((s) => `${twice(runs(data, (id, r) => id === s.id && naiveRuns(id, r)))} ${plainly(s)}`).join(", ");
  return { file, at: data.startedAt, twice: sum(kept, "paidMoreThanOnce"), expected: sum(kept, "expected"), missing: sum(kept, "missing"), final: isFinal(data), date: `${day(data.startedAt)} ${data.startedAt.slice(0, 4)}`, result: data.result, ours: `${n(sum(kept, "paidMoreThanOnce"))} of ${n(sum(kept, "expected"))} paid more than once, ${n(sum(kept, "missing"))} missing`, naive };
}

/** The same in a sentence, for JUDGES.md. */
export function demoLine(root) {
  const d = finalDemo(root);
  return `**${d.final ? "The demo on the final code" : "The newest demo"}, ${d.date}: ${d.result}.** PayOnce: ${d.ours}. The naive sender paid more than once: ${d.naive}. [Report](evidence/${d.file}).`;
}

const HORIZON = { after: "Horizon after the restart", before: "Horizon before the restart", again: "Horizon after paying the same list again" };

/** Our own run of console:testnet, checked against itself before anything is said about it. */
function consoleRun(root) {
  const run = live(root, "console-testnet");
  const [before, after, again] = [HORIZON.before, HORIZON.after, HORIZON.again].map((k) => run.seen[k]);
  const said = new Set(run.seen["what the console said to the repeats"]);
  const clean = (h) => h.paidOnce === h.expected && h.paidMoreThanOnce === 0 && h.missing === 0;
  if (!clean(after) || !clean(again) || said.size !== 1) throw new Error(`${run.file} does not say what the README says`);
  return { ...run, before, after, said: [...said][0], firstPayment: run.seen["per recipient"][0].hashes[0] };
}

/** The recorded run under "What that looks like", in one paragraph. */
export function lookLine(root) {
  const { file, at, before, after, said, firstPayment } = consoleRun(root);
  return `We did exactly that on Stellar testnet on ${fullDay(at)}, ${at.slice(11, 16)} UTC. We killed our payout console when ${before.paidOnce} of ${before.expected} people were paid, then started it again. Horizon, Stellar's public history, shows **${after.paidOnce} of ${after.expected} paid exactly once**. Pressing **Pay all** again showed "${said}" (${link("record", file)}, ${txLink(firstPayment, "one of the payments")})`;
}

/** What the newest recorded `npm run test:attack` said: "13 of 13". */
function attackCount(root) {
  const run = recorded(root, "test-attack", /^SECURITY LAB OK: /m);
  if (!run) throw new Error("evidence/runs/ has no recorded passing run of test:attack");
  return { file: run.file, count: /^SECURITY LAB OK: (\d+ of \d+) attacks held off$/m.exec(run.text)[1] };
}

/** The hash of the deployed contract, and the newest CI run that built the same one. */
function wasm(root) {
  const text = readFileSync(join(root, "reproducible-build.md"), "utf8");
  const hash = /^- Wasm hash: `([0-9a-f]{64})`/m.exec(readFileSync(join(root, "receipt-contract-token.md"), "utf8"))[1];
  const row = text.split("\n").filter((l) => l.includes("GitHub Actions") && l.includes(`\`${hash}\``) && /\| Yes \|$/.test(l)).at(-1);
  if (!row) throw new Error("evidence/reproducible-build.md has no CI run with the hash of the deployed contract");
  const [, run, url] = /\[(run \d+)\]\((https:[^)]+)\)/.exec(row);
  const date = /, (\d+ \w{3} \d{4}) \|/.exec(row)[1];
  return { hash, date, short: `${hash.slice(0, 8)}…${hash.slice(-6)}`, ci: `[CI ${run}](${url})` };
}

/** The headline figures, the newest first, in plain words. */
export function soFarTable(root) {
  const { file, data } = chaos(root, "reports").at(-1);
  const kept = runs(data, payonce);
  const own = consoleRun(root);
  const token = live(root, "token-kill");
  const paid = token.seen[HORIZON.again];
  const demo = finalDemo(root);
  const agent = agentCalls(root);
  const account = live(root, "check-account");
  const found = account.seen.totals.strong;
  const made = account.seen["totals in the report"].moreThanOnce;
  const { ts, rust, file: tests, rustFile } = testCount(root);
  const attacks = attackCount(root);
  const build = wasm(root);
  const testnet = (proof, iso) => `${proof}, ${fullDay(iso)}, Stellar testnet`;
  return table(["What", "Result", "Proof"], [
    ["The payout console, killed in the middle of a list and started again", `**${own.after.paidOnce} of ${own.after.expected} people paid exactly once.** Paying the list again sent 0`, testnet(link("record", own.file), own.at)],
    [`The same kill, paying in ${token.seen.token.asset.split(":")[0]}, a USDC-style test token we issued`, `**${paid.paidOnce} of ${paid.expected} people paid exactly once,** with ${token.seen["receipts in the contract"].length} on-chain receipts`, testnet(link("record", token.file), token.at)],
    [demo.final ? "The demo on the final code" : "The newest demo", `**PayOnce: ${n(demo.twice)} of ${n(demo.expected)} paid twice, ${n(demo.missing)} missing.** Our naive sender paid twice: ${demo.naive}`, testnet(link("report", demo.file), demo.at)],
    [`${n(sum(kept, "expected"))} payments under faults we caused on purpose, in the setups PayOnce protects`, `**${n(sum(kept, "paidMoreThanOnce"))} paid twice, ${n(sum(kept, "missing"))} missing.**${isFinal(data) ? "" : " This run is older than a change to the payment memo ([Limits](#limits-and-safety))"}`, testnet(link("report", file), data.startedAt)],
    [`An AI agent sends the same tool call ${agent.calls} times`, `**${agent.payments} payment**`, testnet(link("record", agent.file), agent.at)],
    ["The account check reads the public history of our naive sender", `**It found ${found === made ? "all " : ""}${n(found)} of ${n(made)} repeated payments**`, testnet(link("record", account.file), account.at)],
    ["Tests", `**${n(ts)} tests and ${n(rust)} contract tests pass. ${attacks.count} attacks are held off**`, `${link("tests", tests)}, ${link("contract", rustFile)}, ${link("attacks", attacks.file)}, ${fullDay(runDate(tests))}, pretend ledger`],
    ["CI builds the contract again from this source", `**Same wasm hash as the deployed contract:** \`${build.short}\``, `${build.ci}, ${link("record", "reproducible-build.md")}, ${build.date}. The contract is on Stellar testnet`],
  ]);
}

/** "runs/2027-01-01T07-10-30-957Z-test.txt" was recorded on 2027-01-01. */
const runDate = (file) => /runs\/(\d{4}-\d\d-\d\d)/.exec(file)[1];

/** The agent's repeated tool call: how often it was sent, and how many payments Horizon shows. */
function agentCalls(root) {
  const mcp = live(root, "mcp-agent");
  const same = mcp.seen["answers of the server"].filter((a, _i, all) => a.tool === "payonce_pay" && a.toolCallId === all[0].toolCallId);
  return { ...mcp, calls: same.length, payments: mcp.seen["payments counted on Horizon"][0].timesPaid };
}

const CONTRACT = "https://stellar.expert/explorer/testnet/contract/";
const REVIEW = "docs/DECISIONS.md#security-review-29-dec";

/** Every feature, with a way to try it and its proof. `short` is the version of JUDGES.md. */
export function boxTable(root, short = false) {
  const report = (script, text = "record") => { const r = live(root, script); return `${link(text, r.file)}, ${r.date}`; };
  const demo = finalDemo(root);
  const demoProof = `${link("demo", demo.file)}, ${demo.date.replace(/ \d{4}$/, "")}`;
  const verify = recorded(root, "verify", /^VERIFY OK$/m);
  const attacks = attackCount(root);
  const build = wasm(root);
  const contract = live(root, "lab-hosted").seen.receiptContract;
  const scan = JSON.parse(readFileSync(join(root, live(root, "mainnet-scan").file), "utf8"));
  const minutes = Math.round((Date.parse(scan.finishedAt) - Date.parse(scan.startedAt)) / 60_000);
  const on = { testnet: "Stellar testnet", mainnet: "Mainnet, read-only", pretend: "Pretend ledger" };
  const rows = [
    ["Library, classic mode", "An app whose servers share one list of payments", `\`npm run demo\`, or the ${page("Quickstart", "docs/#quickstart")}`, demoProof, on.testnet],
    ["Library, receipt mode", "Servers that share nothing. The receipt contract refuses a second payment", `\`npm run demo\`, or open the [receipt contract](${CONTRACT}${contract})`, report("race-receipt", "two servers race"), on.testnet],
    ["Payout console", "A developer who wants to see a payout app with PayOnce in it", "`npm run console:testnet`. Without a network: `npm run console:dry-run`", report("console-testnet"), `${on.testnet}, or pretend ledger`],
    ["MCP server", "An AI agent that pays, and the person who approves it", "[Set it up](docs/WALKTHROUGH.md#4-let-an-ai-agent-pay) with `scripts/mcp-settings.mjs`. Untested in Claude Desktop", report("mcp-agent"), on.testnet],
    ["Account check on the site", "Anybody who wonders whether an account paid twice", `${page("Check an account", "app/check/")}, press **Try an example**`, report("check-account"), on.testnet],
    ["Account check from the command line", "The same, for a real account", "`npm run build`, then `node packages/payonce/dist/cli.js check-account <address> --network mainnet`", report("mainnet-scan", "the same rules on a sample"), on.mainnet],
    ["Live Lab", "Anybody who wants to see it happen now", `${page("Watch it live", "app/live/")}, press **Start a live run**`, report("lab-hosted"), on.testnet],
    ["Issued-token payouts", "Payouts in a token such as USDC. Real USDC has not been paid", "`npm run build`, then `node scripts/live/token-kill.mjs --dry-run`", report("token-kill", "20 payments in our test token").replace("20 payments", `${live(root, "token-kill").seen[HORIZON.again].expected} payments`), `${on.testnet}. Dry run: pretend ledger`],
    ["Mainnet scan", "Anybody who asks how common repeated payments are", `\`npm run build\`, then \`node scripts/live/mainnet-scan.mjs\`. No key. Ours took ${minutes} minutes`, `${report("mainnet-scan", "totals")}, [what they mean](docs/market-evidence.md#repeated-payments-on-mainnet-counted)`, on.mainnet],
    ["Security review", "A developer who must trust the code", "[Read the findings](docs/CLAIMS.md#findings-of-our-security-review)", `[A critical bug, found and fixed](${REVIEW}), [its tests](${TESTS}/engine.test.ts)`, on.pretend],
    ["Security Lab", "A developer who wants to attack it", "`npm run test:attack`", link(`${attacks.count} attacks held off`, attacks.file), on.pretend],
    ["Reproducible contract build", "Anybody who asks what code is on the ledger", "`stellar contract build --locked`, and compare the hash", `${build.ci}, ${link("record", "reproducible-build.md")}`, on.testnet],
    ["`npm run verify`, and the Verify page", "Anybody who does not want to believe us", `\`npm run verify\`, or ${page("Verify", "app/verify/")} in the browser`, link("recorded output", verify.file), on.testnet],
  ];
  return short ? table(["Feature", "Try it", "Proof", "Network"], rows.map(([a, , ...rest]) => [a, ...rest])) : table(["Feature", "Who it's for", "Try it", "Proof", "Network"], rows);
}

/** The public reports of the same problem, counted from the list in docs/market-evidence.md. */
function outsideReports(root) {
  const rows = readFileSync(join(root, "..", "docs", "market-evidence.md"), "utf8").split("\n").filter((l) => l.startsWith("|") && /\[(issue|PR) #\d+\]/.test(l));
  return { reports: rows.length, projects: new Set(rows.map((l) => l.split("|")[1].trim())).size };
}

/** How many teams meet it, as far as we measured. Never a rate. */
export function marketText(root) {
  const { reports, projects } = outsideReports(root);
  const { file, at, seen } = live(root, "mainnet-scan");
  return `The demand is public: [${reports} public issues and pull requests in ${projects} Stellar projects](docs/market-evidence.md) are about retries and repeated payments.\n\nIn a fixed sample of ${seen.totals.scanned} busy mainnet accounts, read only on ${fullDay(at)}, ${seen.totals.withStrong} had payments that look repeated (${link("totals", file)}, [method](docs/market-evidence.md#repeated-payments-on-mainnet-counted)). This is not a rate of double payments: the sample is busy accounts only, and bots, exchanges, airdrops and recurring pay look the same.`;
}

/** The four judging criteria, each with its answer and two or three proofs. */
export function criteriaTable(root) {
  const { file, data } = chaos(root, "reports").at(-1);
  const kept = runs(data, payonce);
  const own = consoleRun(root);
  const demo = finalDemo(root);
  const { total, file: tests } = testCount(root);
  const attacks = attackCount(root);
  const build = wasm(root);
  const { reports, projects } = outsideReports(root);
  const scan = live(root, "mainnet-scan").seen.totals;
  const contract = live(root, "lab-hosted").seen.receiptContract;
  return table(["Criterion", "What to look at", "Proof"], [
    ["**Working product** (30)", `The ${page("live site", "")} and its ${page("live Lab", "app/live/")}, \`npm run console:testnet\`, \`npm run demo\`, the ${page("Verify page", "app/verify/")}, and the [receipt contract](${CONTRACT}${contract}) on testnet. ${n(sum(kept, "expected"))} payments under faults, in the setups it protects: ${n(sum(kept, "paidMoreThanOnce"))} paid twice, ${n(sum(kept, "missing"))} missing`, `${link("fault run", file)} · ${link(`console killed, ${own.after.paidOnce} of ${own.after.expected} paid once`, own.file)} · ${link("demo", demo.file)}`],
    ["**Innovation** (25)", "The receipt contract refuses a second payment on the ledger itself. A new transaction is built only when the old one is proven dead. AI agents get the same protection, with a cap and an approval. [What only PayOnce does](#what-only-payonce-does)", `${link("two servers race, one pays", live(root, "race-receipt").file)} · ${link("proven dead, then paid once", live(root, "expiry").file)} · ${link("an agent repeats itself", live(root, "mcp-agent").file)}`],
    ["**Market fit** (25)", `Teams and apps that pay many people from code, and AI agents that pay. ${reports} public issues and pull requests in ${projects} Stellar projects. In a fixed sample of ${scan.scanned} busy mainnet accounts, read only, ${scan.withStrong} had payments that look repeated. This is not a rate of double payments. Three ways to use it: library, MCP server, account check`, `[the issues](docs/market-evidence.md) · ${link("mainnet sample, totals", live(root, "mainnet-scan").file)} · [who it is for](#who-it-is-for)`],
    ["**Code quality** (20)", `${total} tests, TypeScript and Rust. ${attacks.count} named attacks held off. CI builds the deployed contract again and compares the hash. Our security review found a critical bug; it is fixed, with tests. \`npm run verify\` counts all results again`, `${link("tests", tests)} · ${build.ci} · [security review](docs/CLAIMS.md#findings-of-our-security-review)`],
  ]);
}

/** What the record holds beyond the first table: the kills, and where it happened. */
export function killsLine(root) {
  const { file, data } = chaos(root, "reports").at(-1);
  const kept = runs(data, payonce);
  const crash = live(root, "crash-recovery");
  const consoles = [["payout console", live(root, "console-kill")], ["paying in a token", live(root, "token-kill")], ["our run of console:testnet", live(root, "console-testnet")]];
  return `**Programs killed on purpose, PayOnce side:** ${kills(kept)} in the ${link("full run", file)}, ${crash.seen.cases.length} ${link("inside a single payment", crash.file)}, and ${consoles.length} times the payout console (${consoles.map(([text, k]) => link(text, k.file)).join(", ")}). Everybody was paid once.\n\nThe ${n(sum(kept, "expected"))} payments of the first table are the full run's scenarios ${[...new Set(data.scenarios.filter((s) => s.runs.some((r) => payonce(s.id, r))).map((s) => s.id))].join(", ")}.`;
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
    [`The console saves all ${before.expected} payments, then pays the first ${early.length}`, `${at(early[0].ledger)} to ${at(early.at(-1).ledger)}`, early.map((t, i) => txLink(t.hash, String(i + 1))).join(" · ")],
    [`**The console is killed** (\`${exit.signal}\`). Its own file says ${states.CONFIRMED} paid, ${states.INTENT_SAVED} only saved`, `before ${at(before.atLedger)}`, link("record", file)],
    [`The public ledger is counted: ${before.paidOnce} of ${before.expected} paid`, at(before.atLedger), link("record", file)],
    [`The console is started again. It goes on by itself and pays the other ${late.length}`, `${at(late[0].ledger)} to ${at(late.at(-1).ledger)}`, late.map((t, i) => txLink(t.hash, String(early.length + i + 1))).join(" · ")],
    [`**Counted again: ${after.paidOnce} of ${after.expected} paid once, ${after.paidMoreThanOnce} twice, ${after.missing} missing**`, at(after.atLedger), link("record", file)],
    [`The whole list is sent a second time. Still ${again.paidOnce} of ${again.expected} paid once`, at(again.atLedger), link("record", file)],
  ];
  const story = `On ${day(data.startedAt)} 2026, from ${start} to ${end} UTC, our payout console had ${before.expected} people to pay on Stellar testnet. We killed it after ${early.length}. We started it again. It finished the list, and ${after.paidOnce} of ${after.expected} people were paid once ([record](evidence/${file})).`;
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
  return `**The same kill, paid in an issued token.** On ${day(at)} ${at.slice(0, 4)}, ${at.slice(11, 16)} UTC, the payout console paid ${after.expected} people on Stellar testnet in ${token.asset.split(":")[0]}, a USDC-style test token we issued ([its contract](https://stellar.expert/explorer/testnet/contract/${token.contract})). We killed it when ${before.paidOnce} of ${before.expected} were paid, and started it again. Horizon shows ${after.paidOnce} of ${after.expected} paid once, ${after.paidMoreThanOnce} twice, ${after.missing} missing. Sending the whole list again changed nothing, and the receipt contract holds ${receipts.length} receipts (${link("record", file)}, check: \`counts live/token-kill\`).`;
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
  return [
    `**Bad replies do not cause a second payment.** With lost, false and slow replies, PayOnce paid ${twice(lost)} people more than once. The naive sender: ${twice(naiveLost)}. (${report}; ${check("counts chaos S1")}, \`S2\`, \`S3\`)`,
    `**Neither does a crash.** With ${kills(killed)} kills in the middle of its lists, PayOnce paid ${twice(killed)} more than once. The naive sender, killed ${kills(naiveKilled)} times: ${twice(naiveKilled)}. (${report}; ${check("counts chaos S4")})`,
    `**Nor does a crash inside a payment.** We killed the program at ${crash.seen.cases.length} named points, for example after sending and before saving the result: ${once(crash.seen["payments counted on Horizon"])}. (${link("data", crash.file)}; ${check("ledger, live/crash-recovery")})`,
    `**Two servers that do not know each other pay once, in receipt mode.** PayOnce: ${twice(two)} paid more than once. The naive sender: ${twice(naiveTwo)}. (${report}; ${check("counts chaos S5b")})`,
    `**The contract stops the second payment.** The blocked duplicate moved no money and cost ${n(race.seen["the blocked duplicate"].feeCharged)} stroops in fees (1 XLM is 10,000,000 stroops). (${link("data", race.file)}; ${check("ledger, live/race-receipt")})`,
    `**A new transaction is safe once the old one is proven dead.** After the first one expired, ${once(expiry.seen["payments counted on Horizon"])}. (${link("data", expiry.file)}; ${check("ledger, live/expiry")})`,
    `**A reply can say "try later" after the money has moved.** We sent one signed payment ${statuses.length} times. It landed once, and ${statuses.filter((s) => s === "TRY_AGAIN_LATER").length} of the ${statuses.length} replies were \`TRY_AGAIN_LATER\`. (${link("data", "spike-2026-12-23.md")}; check: ${txLink(landed, "the transaction")}, by hand)`,
    `**An AI agent that repeats itself pays once.** The same tool call, sent ${agentCalls(root).calls} times, made ${agentCalls(root).payments} payment. (${link("data", mcp.file)}; ${check("counts live/mcp-agent")})`,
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
  return `<details>\n<summary><b>What <code>npm run verify</code> prints, every line</b> (from a recorded run)</summary>\n\n\`\`\`text\n${output.join("\n")}\n\`\`\`\n\nCopied from [this recorded run](evidence/${run.file}).\n\n</details>`;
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
