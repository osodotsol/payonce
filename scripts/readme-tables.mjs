// Makes the README's tables from files: receipts and tests from evidence/, attacks from the list the tests use.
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

/** The newest report of one live script that passed. */
function live(root, script) {
  const files = readdirSync(join(root, "live")).filter((f) => f.startsWith(`${script}-2`) && f.endsWith(".json")).sort().reverse();
  for (const f of files) {
    const data = JSON.parse(readFileSync(join(root, "live", f), "utf8"));
    if (data.result === "PASS") return { file: `live/${f}`, date: day(data.startedAt), seen: data.observations };
  }
  throw new Error(`evidence/live/ has no ${script} run that passed`);
}

function chaos(root, folder) {
  return readdirSync(join(root, folder)).filter((f) => /^chaos-.*\.json$/.test(f) && !f.endsWith(".manifest.json")).sort()
    .map((f) => ({ file: `${folder}/${f.replace(/\.json$/, ".md")}`, data: JSON.parse(readFileSync(join(root, folder, f), "utf8")) }))
    .filter(({ data }) => data.result === "PASS" && !data.dryRun);
}
const runs = (data, keep) => data.scenarios.flatMap((s) => s.runs.filter((r) => keep(s.id, r)));
const sum = (list, field) => list.reduce((total, r) => total + r.audit[field], 0);
const payonce = (_id, r) => r.sender !== "naive" && r.protected;
const once = (payments) => `${payments.filter((p) => p.timesPaid === 1).length} of ${payments.length} paid once`;

/** The one table of receipts. `root` is the evidence folder. */
export function receiptsTable(root) {
  const rows = [];
  const row = (what, shows, date, proof) => rows.push([what, shows, `testnet, recorded ${date}`, proof]);
  const counts = (list) => `${n(sum(list, "paidMoreThanOnce"))} of ${n(sum(list, "expected"))} paid more than once, ${n(sum(list, "missing"))} missing`;

  const full = chaos(root, "reports").at(-1);
  const others = [...chaos(root, "reports").slice(0, -1).map((r) => ["Quick run", r]), ...chaos(root, "demo").map((r) => ["Demo run", r])];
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

/** The named attacks: each one is a test that `npm run test:attack` runs. */
export function attacksTable() {
  return table(["Attack", "Expected result", "Test"], ATTACKS.map((a) => [a.attack, a.expected, `[${a.file}.test.ts](${TESTS}/${a.file}.test.ts): ${[a.test].flat().map((t) => `\`${t}\``).join(", ")}`]));
}
