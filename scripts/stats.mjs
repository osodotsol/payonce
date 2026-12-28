// Fills the README's generated blocks: the stats from the latest chaos report in evidence/reports/, and the tables of
// receipts, tests and attacks (scripts/readme-tables.mjs). Nobody types a figure.
//   node scripts/stats.mjs --check   writes nothing; fails if a block is not what the files say
// Command: npm run stats
// Proves: every figure in the README's generated blocks is copied from evidence/, never typed.

import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { headline, judge } from "../chaos/report.mjs";
import { attacksTable, receiptsTable, testsTable } from "./readme-tables.mjs";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const REPORTS = join(ROOT, "evidence", "reports");
const README = join(ROOT, "README.md");
const START = "<!-- stats:start -->";
const END = "<!-- stats:end -->";
const NONE = "No testnet chaos run has been recorded yet.";

/** The text that goes between the markers, from a finished chaos report. */
export function statsText(data, reportName) {
  if (data.dryRun) throw new Error("this is a dry run: it proves nothing about testnet");
  if (!data.finishedAt || !["PASS", "FAIL"].includes(data.result) || data.error) throw new Error("this run did not finish");
  if (data.result === "PASS" && judge({ ...data, unexpected: [] }).result !== "PASS") throw new Error("the report contradicts itself");
  return `${headline(data)}\n\nResult: ${data.result}. Report: [${reportName}](evidence/reports/${reportName}).`;
}

export function withStats(readme, data, reportName) {
  const [start, end] = [readme.indexOf(START), readme.indexOf(END)];
  if (start < 0 || end < start) throw new Error("the README has no place for the stats");
  const text = statsText(data, reportName);
  return `${readme.slice(0, start + START.length)}\n${text.replaceAll("\n", "\n\n")}\n${readme.slice(end)}`;
}

/** The newest finished chaos report in evidence/reports/, or null. */
export function latestReport(reportsDir = REPORTS) {
  if (!existsSync(reportsDir)) return null;
  const reports = readdirSync(reportsDir)
    .filter((f) => /^chaos-.*\.json$/.test(f) && !f.endsWith(".manifest.json"))
    .map((f) => ({ file: f, data: JSON.parse(readFileSync(join(reportsDir, f), "utf8")) }))
    .filter((r) => !r.data.dryRun && r.data.finishedAt && ["PASS", "FAIL"].includes(r.data.result) && !r.data.error)
    .sort((a, b) => String(b.data.startedAt).localeCompare(String(a.data.startedAt)));
  if (!reports.length) return null;
  const { file, data } = reports[0];
  return { data, name: file.replace(/\.json$/, ".md") };
}

/** Puts `text` between the markers called `name`. */
export function fill(readme, name, text) {
  const [open, close] = [`<!-- ${name}:start -->`, `<!-- ${name}:end -->`];
  const [start, end] = [readme.indexOf(open), readme.indexOf(close)];
  if (start < 0 || end < start) throw new Error(`the README has no place for the ${name}`);
  return `${readme.slice(0, start + open.length)}\n${text}\n${readme.slice(end)}`;
}

/** The README with all its generated blocks filled. */
export function fillAll(readme, evidence = join(ROOT, "evidence")) {
  const latest = latestReport(join(evidence, "reports"));
  if (!latest) throw new Error(NONE);
  let text = withStats(readme, latest.data, latest.name);
  for (const [name, make] of [["receipts", receiptsTable], ["tests", testsTable], ["attacks", attacksTable]]) text = fill(text, name, make(evidence));
  return text;
}

if (import.meta.main) {
  try {
    const old = readFileSync(README, "utf8").replaceAll("\r\n", "\n");
    const text = fillAll(old);
    if (!process.argv.includes("--check")) writeFileSync(README, text);
    else if (text !== old) throw new Error("README.md is not what evidence/ says. Run: npm run stats");
    console.log(process.argv.includes("--check") ? "README.md: every generated block is what evidence/ says" : "README.md: generated blocks filled");
  } catch (e) {
    console.error(`stats: ${e.message}`);
    process.exitCode = 2;
  }
}
