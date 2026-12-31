// Generates evidence/README.md: one row per evidence file — what it shows and how to rerun it.
// Command: npm run evidence:index
// Proves: the evidence index matches the files on disk and the headers they carry.
//
// Rows come from report headers (chaos/report.mjs writes `header` into every new report), from the
// M2 live reports' own fields (script, startedAt, result) plus the script's `// Proves:` line, and
// from the LEGACY table below for files written before headers existed.

import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { scriptHeader } from "../chaos/header.mjs";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const EVIDENCE = join(ROOT, "evidence");

/** Files written before headers existed. Each entry says what the file itself records. */
const LEGACY = {
  "spike-2026-12-23.md": ["Feasibility spike, 23 Dec: safe resend, expiry, one of two racing transactions pays.", "node evidence/spike.mjs (recorded by the operator in this file)"],
  "spike.mjs": ["Script of the 23 Dec feasibility spike.", "node evidence/spike.mjs"],
  "spike-sqlite.md": ["Four processes race one key in node:sqlite; exactly one wins.", "node bench/spike-sqlite.mjs"],
  "spike-ledgerbounds.md": ["An expired classic transaction is refused with txTooLate.", "node bench/spike-ledgerbounds.mjs"],
  "spike-ledgerbounds-output.txt": ["Raw output of the ledger-bounds spike.", "node bench/spike-ledgerbounds.mjs"],
  "testnet-costs.md": ["Measured testnet cost of a deploy and of one receipt pay (M0 contract).", "stellar contract deploy / invoke --cost (commands in the file)"],
  "receipt-contract-token.md": ["The current receipt contract: ID, wasm hash, upload and deploy cost.", "stellar contract deploy --wasm ... --cost (command in the file)"],
  "cli-deploy-receipt.md": ["payonce deploy-receipt works on testnet and is safe to repeat.", "node packages/payonce/dist/cli.js deploy-receipt --network testnet"],
  "cli-deploy-receipt.json": ["Horizon's record of the deploy-receipt transaction.", "node packages/payonce/dist/cli.js deploy-receipt --network testnet"],
  "horizon-operations.json": ["How Horizon lists the three M2a payments; used to test the payment counter.", "read from Horizon (see note in the file)"],
  "horizon-operations-m2b.json": ["Every operation of the four M2b runs as Horizon lists them; used to test the ledger audit.", "read from Horizon (see note in the file)"],
  "COSTS.md": ["Cost table: Horizon fee_charged of every transaction in the reports, plus measured deploy, upload and blocked-duplicate costs.", "npm run evidence:sums"],
  "receipt-lifetime.md": ["How long testnet keeps a receipt, read from the ledger: about 7 days, not the 31 the contract asks for. And until when the contract itself lives, extended on 30 Dec.", "stellar network settings --network testnet (command in the file)"],
  "reproducible-build.md": ["The deployed contract built again from this source, with two compilers on two systems.", "stellar contract build --locked (commands in the file)"],
  "PROTOCOL-chaos.txt": ["Pass rules for the chaos run, fixed before any live run.", "read only (fixed before the run)"],
  "PROTOCOL-demo.txt": ["Pass rules for the demo, fixed before any live run.", "read only (fixed before the run)"],
  "PROTOCOL-console.txt": ["Pass rules for the payout console being killed in the middle of a list, fixed before any live run.", "read only (fixed before the run)"],
  "PROTOCOL-console-testnet.txt": ["Pass rules for our own run of npm run console:testnet, killed in the middle of the list, fixed before any live run.", "read only (fixed before the run)"],
  "PROTOCOL-audit-account.txt": ["Pass rules for checking an account for possible duplicates, fixed before the code and any live run.", "read only (fixed before the run)"],
  "PROTOCOL-token.txt": ["Pass rules for a payout in an issued test token being killed in the middle of the list, fixed before the code and any live run.", "read only (fixed before the run)"],
  "PROTOCOL-mainnet-scan.txt": ["Method and pass rules for counting possible duplicate payments on mainnet, totals only, fixed before the code and any run.", "read only (fixed before the run)"],
  "PROTOCOL-mcp.txt": ["Pass rules for a repeated tool call through the MCP server, fixed before the code and any live run.", "read only (fixed before the run)"],
};

function walk(dir, base = dir) {
  const out = [];
  for (const name of readdirSync(dir).sort()) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) out.push(...walk(full, base));
    else out.push(relative(base, full).split("\\").join("/"));
  }
  return out;
}

const json = (file) => JSON.parse(readFileSync(file, "utf8"));
const md = (text) => String(text).replaceAll("|", "\\|").replaceAll("\n", " ");

function liveScript(script) {
  return scriptHeader(join(ROOT, "scripts", "live", `${script}.mjs`));
}

/** The row for one file: { shows, rerun }. */
function describe(rel, file) {
  const name = rel.split("/").at(-1);
  if (rel === "README.md" || rel === "SHA256SUMS") return null;
  if (rel.startsWith("runs/") && rel.endsWith(".txt")) {
    const text = readFileSync(file, "utf8");
    const field = (label) => new RegExp(`^${label}: (.+)$`, "m").exec(text)?.[1] ?? "?";
    return { shows: `Exit code ${field("exit code")} · ${field("date \\(UTC\\)")} · full output of a check on commit ${field("commit").slice(0, 7)}`, rerun: field("command") };
  }
  if (rel.endsWith(".jsonl")) {
    const report = name.replace(/-proxy-(classic|receipt)\.jsonl$/, ".json");
    const reportFile = join(dirname(file), report);
    let command = `node scripts/live/${report.replace(/-\d{4}-\d{2}-\d{2}T.*$/, "")}.mjs`;
    try {
      const h = json(reportFile).header;
      if (h) command = h.command;
    } catch { /* the sibling report has its own row */ }
    return { shows: `Fault proxy log of ${report}: one JSON line per call.`, rerun: command };
  }
  if (rel.endsWith(".json")) {
    let data;
    try {
      data = json(file);
    } catch {
      return LEGACY[name] ? { shows: LEGACY[name][0], rerun: LEGACY[name][1] } : { shows: "(not JSON)", rerun: "—" };
    }
    if (data.header) {
      const result = data.result ? `${data.result} · ` : "";
      return { shows: `${result}${data.header.date} · ${data.header.proves}`, rerun: data.header.command };
    }
    if (data.script && data.startedAt) {
      const own = liveScript(data.script);
      return {
        shows: `${data.result} · ${data.startedAt} · ${own.proves ?? data.script}`,
        rerun: own.command ?? `node scripts/live/${data.script}.mjs`,
      };
    }
    const legacy = LEGACY[name];
    if (legacy) return { shows: `${data.readAt ? `${data.readAt} · ` : ""}${legacy[0]}`, rerun: legacy[1] };
    return { shows: "JSON record", rerun: "—" };
  }
  if (rel.endsWith(".md")) {
    const sibling = join(dirname(file), name.replace(/\.md$/, ".json"));
    const report = existsSync(sibling) ? json(sibling) : null;
    if (report?.header) {
      return { shows: `${report.result ?? ""} report · ${report.header.date} · ${report.header.proves}`, rerun: report.header.command };
    }
  }
  const legacy = LEGACY[name];
  return legacy ? { shows: legacy[0], rerun: legacy[1] } : { shows: "Evidence file", rerun: "—" };
}

export function buildIndex(evidenceRoot = EVIDENCE) {
  const rows = [];
  for (const rel of walk(evidenceRoot)) {
    const entry = describe(rel, join(evidenceRoot, rel));
    if (entry) rows.push(`| [${rel}](${rel}) | ${md(entry.shows)} | \`${md(entry.rerun)}\` |`);
  }
  return [
    "# Evidence index",
    "",
    "Generated by `scripts/evidence-index.mjs` (`npm run evidence:index`) from the headers the reports carry",
    "(date UTC, command, what it proves). Do not edit by hand. The SHA-256 of every file here except",
    "`SHA256SUMS` itself is in [SHA256SUMS](SHA256SUMS), written by `npm run evidence:sums`.",
    "",
    "| File | What it shows | How to rerun |",
    "| --- | --- | --- |",
    ...rows,
    "",
  ].join("\n");
}

export function writeIndex(evidenceRoot = EVIDENCE) {
  writeFileSync(join(evidenceRoot, "README.md"), buildIndex(evidenceRoot));
}

if (import.meta.main) {
  try {
    writeIndex();
    console.log("evidence/README.md written");
  } catch (e) {
    console.error(`evidence:index: ${e.message}`);
    process.exitCode = 2;
  }
}
