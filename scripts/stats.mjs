// Fills the README stats block from the latest chaos report in evidence/reports/. Nobody types a figure.
// Command: npm run stats
// Proves: the README stats block is copied from the latest finished chaos report, never typed.

import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { headline, judge } from "../chaos/report.mjs";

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

export function writeStats({ readmeFile = README, reportsDir = REPORTS } = {}) {
  const readme = readFileSync(readmeFile, "utf8");
  const latest = latestReport(reportsDir);
  const text = latest ? statsText(latest.data, latest.name) : NONE;
  const [start, end] = [readme.indexOf(START), readme.indexOf(END)];
  if (start < 0 || end < start) throw new Error("the README has no place for the stats");
  writeFileSync(readmeFile, `${readme.slice(0, start + START.length)}\n${text.replaceAll("\n", "\n\n")}\n${readme.slice(end)}`);
  return latest ? latest.name : null;
}

if (import.meta.main) {
  try {
    const name = writeStats();
    console.log(name ? `README.md stats filled from ${name}` : "README.md stats: no chaos report yet");
  } catch (e) {
    console.error(`stats: ${e.message}`);
    process.exitCode = 2;
  }
}
