// Turns the data of a chaos run into its verdict, its report and its headline. No figure in them comes
// from anywhere else.

import { headerMarkdown } from "./header.mjs";
import { LABEL } from "./naive/naive-sender.mjs";
import { plain } from "./secrets.mjs";

const NAMES = { naive: "naive", classic: "PayOnce classic", receipt: "PayOnce receipt" };
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const runsOf = (data) => data.scenarios.flatMap((s) => s.runs.map((r) => ({ ...r, scenario: s.id })));

/**
 * PASS means: wherever PayOnce promises to protect, every payment landed exactly once, nothing else was
 * paid, it said so itself, and the faults really happened. Naive runs and the documented unsafe setup are
 * reported, not judged.
 */
export function judge(data, naivePayers = []) {
  const failures = [];
  for (const r of runsOf(data)) {
    if (r.error) failures.push(`${r.group}: ${r.error}`);
    if (!r.protected) continue;
    if (r.crashes !== r.killsPlanned) failures.push(`${r.group}: ${r.crashes} of ${plural(r.killsPlanned, "planned kill")} happened`);
    const { dropReply, http5xx, delayed, rewritten } = r.faults;
    const hasRules = Object.keys(data.scenarios.find((s) => s.id === r.scenario).rules).length > 0;
    if (hasRules && dropReply + http5xx + delayed + rewritten === 0) failures.push(`${r.group}: no fault was injected, so nothing was tested`);
    const { expected, paidOnce, paidMoreThanOnce, missing } = r.audit;
    if (paidMoreThanOnce) failures.push(`${r.group}: ${paidMoreThanOnce} paid more than once`);
    if (missing) failures.push(`${r.group}: ${missing} missing`);
    if (paidOnce === expected && r.states.CONFIRMED !== expected) failures.push(`${r.group}: all paid, but only ${r.states.CONFIRMED ?? 0} of ${expected} reported CONFIRMED`);
  }
  const stray = data.unexpected.filter((u) => !naivePayers.includes(u.payer));
  if (stray.length) failures.push(`${plural(stray.length, "payment")} by PayOnce that nobody asked for`);
  if (!runsOf(data).some((r) => r.protected && r.audit.expected > 0)) failures.push("nothing here tests what PayOnce promises");
  return { failures, result: failures.length ? "FAIL" : "PASS" };
}

function total(runs) {
  const sum = (f) => runs.reduce((n, r) => n + f(r), 0);
  return {
    payments: sum((r) => r.audit.expected),
    doubles: sum((r) => r.audit.paidMoreThanOnce),
    extra: sum((r) => r.audit.extraPayments),
    missing: sum((r) => r.audit.missing),
  };
}

/** A few sentences for the README, from the same data. */
export function headline(data) {
  const runs = runsOf(data);
  const kept = total(runs.filter((r) => r.protected));
  const naive = total(runs.filter((r) => r.sender === "naive"));
  const unsafe = runs.filter((r) => r.sender !== "naive" && !r.protected);
  const kills = runs.filter((r) => r.protected).reduce((n, r) => n + r.crashes, 0);
  const lines = [
    `**PayOnce: ${plural(kept.payments, "payment")}, ${plural(kept.doubles, "double payment")}, ${kept.missing} missing**${kills ? `, through ${plural(kills, "process kill")}` : ""} (scenarios ${[...new Set(runs.filter((r) => r.protected).map((r) => r.scenario))].join(", ")}).`,
    `Under the same seeded faults, a ${LABEL.split(",")[0]} (${LABEL.split(", ")[1]}) made ${plural(naive.payments, "payment")} and paid ${naive.doubles} of them more than once (${plural(naive.extra, "extra payment")}; ${naive.missing} missing).`,
  ];
  for (const r of unsafe) {
    lines.push(`Documented limit, ${r.scenario}: two workers with separate stores in classic mode are not protected; ${r.audit.paidMoreThanOnce} of ${plural(r.audit.expected, "payment")} landed more than once. Use receipt mode or a shared store there.`);
  }
  lines.push(`Counted from Horizon alone, seed ${data.options.seed}, ${data.startedAt.slice(0, 10)}, ${data.dryRun ? `**${data.dryRun}**` : "testnet"}.`);
  return lines.join("\n");
}

const table = (head, rows) => [`| ${head.join(" | ")} |`, `| ${head.map(() => "---").join(" | ")} |`, ...rows.map((r) => `| ${r.map((c) => String(c).replaceAll("|", "\\|").replaceAll("\n", " ")).join(" | ")} |`)];

export function toMarkdown(data) {
  const runs = runsOf(data);
  const done = data.result === "PASS" || data.result === "FAIL";
  const tx = (hash) => (data.dryRun ? `\`${hash}\`` : `[\`${hash}\`](https://stellar.expert/explorer/testnet/tx/${hash})`);
  const out = [`# Chaos run ${data.runId}`, ""];
  if (data.dryRun) out.push(`> **${data.dryRun}** Nothing here says anything about testnet.`, "");
  if (data.header) out.push(headerMarkdown(data.header), "");
  out.push(
    `**Result: ${data.result}**${done ? "" : " (the run has not finished, or was interrupted; what is below was counted)"}`, "",
    ...[...data.failures, ...(data.error ? [data.error] : [])].map((f) => `- ${f.replaceAll("\n", " ")}`), ...(data.failures.length || data.error ? [""] : []),
    "Written by `chaos/report.mjs` from the JSON file next to it. No figure was typed by hand.", "",
  );
  if (runs.length) out.push("## In short", "", headline(data), "");
  out.push(
    "## Setup", "",
    ...table(["", ""], [
      ["Started", data.startedAt], ["Finished", data.finishedAt ?? "not finished"], ["Seed", data.options.seed],
      ["Payments", `${data.options.payments} per scenario and sender, ${data.amount} XLM each, a new recipient for each payment, paid once by each sender`],
      ["Payers", `${data.options.payers} per sender, each working through its own list, all at the same time`],
      ["Receipt contract", data.receiptContract],
      ["Client timeout", `${data.timing.timeoutMs} ms`], ["Run it again", `\`${data.command}\``],
    ]), "",
    `"naive" is a ${LABEL}. It takes a lost reply, a 503, TRY_AGAIN_LATER or ERROR to mean "not sent", and sends a new transaction, up to 3 tries.`, "",
    "Every sender meets the same fault schedule: which of a payer's calls are hit depends only on the seed, the method and how many such calls it has made. The totals differ, because the senders make different numbers of calls.", "",
    "The counts below come from Horizon only, not from what the senders reported. In receipt mode the ledger shows each payment's key. Classic payments carry no key there, so they are told apart by payer and recipient.", "",
  );
  if (runs.length) {
    out.push(
      "## What the ledger shows", "",
      ...table(["Scenario", "Sender", "Payments", "Paid once", "Paid more than once", "Extra payments", "Missing", "Failed transactions"],
        runs.map((r) => [r.scenario, NAMES[r.sender] + (r.sender !== "naive" && !r.protected ? " (documented limit)" : ""), r.audit.expected, r.audit.paidOnce, r.audit.paidMoreThanOnce, r.audit.extraPayments, r.audit.missing, r.audit.failedTransactions])), "",
      "## What was done to them", "",
      ...table(["Scenario", "Sender", "RPC calls", "Replies lost", "503s", "Delayed", "Replies falsified", "Real RPC errors", "Process kills", "Restarts", "Seconds"],
        runs.map((r) => [r.scenario, NAMES[r.sender], r.faults.calls, r.faults.dropReply, r.faults.http5xx, r.faults.delayed, r.faults.rewritten, r.faults.upstreamErrors + r.faults.upstreamRefused, r.crashes, r.restarts, r.seconds])), "",
      "## What they reported", "",
      ...table(["Scenario", "Sender", "States", "Needs attention"],
        runs.map((r) => [r.scenario, NAMES[r.sender], Object.entries(r.states).map(([s, n]) => `${n} ${s}`).join(", "), r.attention.length])), "",
    );
    const attention = runs.flatMap((r) => r.attention.map((a) => [a.payment, a.reason]));
    if (attention.length) out.push("### Reasons for NEEDS_ATTENTION", "", ...table(["Payment", "Reason"], attention), "");
  }
  out.push("## Scenarios", "");
  for (const s of data.scenarios) {
    const workers = { one: "one worker process", shared: "two worker processes, one store", separate: "two worker processes, a store each" }[s.workers];
    out.push(`- **${s.id}**: ${s.title}. ${workers[0].toUpperCase()}${workers.slice(1)}. Seed \`${s.seed}\`. Proxy rules: \`${JSON.stringify(s.rules)}\``);
  }
  if (data.unexpected.length) out.push("", "## Payments nobody asked for", "", ...table(["Payer", "Recipient", "Stroops", "Why", "Transaction"], data.unexpected.map((u) => [u.payer, u.recipient, u.stroops, u.why, tx(u.hash)])));
  out.push("", "## Appendix: every transaction", "", "### Creating the throwaway accounts", "", ...data.setup.map((h) => `- ${tx(h)}`), "");
  for (const r of runs) {
    out.push(`### ${r.group}`, "", ...table(["Payment", "Outcome", "Ledger", "Transaction"], r.transactions.map((t) => [t.payment.split(":").at(-1), t.outcome, t.ledger, tx(t.hash)])), "");
  }
  return `${plain(out.join("\n")).trimEnd()}\n`;
}

/** How often each recipient was paid, sender by sender, and every payment's hash. For a terminal. */
export function recipientLines(data) {
  const cell = (v, n) => String(v).padStart(n);
  return data.scenarios.flatMap((s) => [
    "", `${s.id}: ${s.title}`, "",
    `${"times paid, per recipient".padEnd(58)}${s.runs.map((r) => cell(NAMES[r.sender], 17)).join("")}`,
    ...s.runs[0].recipients.map(({ recipient }, i) => `${recipient.padEnd(58)}${s.runs.map((r) => cell(r.recipients[i].received === 1 ? "1" : `${r.recipients[i].received} !!`, 17)).join("")}`),
    "", "transactions that paid:",
    ...s.runs.flatMap((r) => r.transactions.filter((t) => t.outcome.startsWith("paid")).map((t) => `  ${NAMES[r.sender].padEnd(16)} ${t.recipient.slice(0, 6)}…  ${t.hash}${t.outcome === "paid" ? "" : `  (${t.outcome})`}`)),
  ]);
}

/** The senders side by side, for a terminal. */
export function resultLines(data) {
  const cell = (v, n) => String(v).padStart(n);
  const lines = [`${"".padEnd(28)}${["payments", "once", "twice+", "missing"].map((h) => cell(h, 10)).join("")}`];
  for (const r of runsOf(data)) {
    const a = r.audit;
    lines.push(`${`${r.scenario}  ${NAMES[r.sender]}`.padEnd(28)}${[a.expected, a.paidOnce, a.paidMoreThanOnce, a.missing].map((v) => cell(v, 10)).join("")}${r.sender !== "naive" && !r.protected ? "  (documented limit)" : ""}`);
  }
  lines.push(`naive = ${LABEL}`);
  return lines;
}
