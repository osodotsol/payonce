// Fills the generated blocks of README.md, JUDGES.md, hackathon.md, docs/CLAIMS.md, docs/SECURITY-LAB.md and docs/market-evidence.md: the stats from the latest chaos report
// in evidence/reports/, and the tables and lists of scripts/readme-tables.mjs. Nobody types a figure.
//   node scripts/stats.mjs --check   writes nothing; fails if a block is not what the files say
// Command: npm run stats
// Proves: every figure in the generated blocks is copied from evidence/, never typed.

import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { headline, judge } from "../chaos/report.mjs";
import * as tables from "./readme-tables.mjs";

const { attacksTable, badges, boxTable, criteriaTable, demoLine, findings, killProof, killsLine, limitLine, lookLine, marketText, receiptsTable, scanText, shortAttacksTable, soFarTable, testsTable, tokenLine, verifyOutput } = tables;

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const REPORTS = join(ROOT, "evidence", "reports");
const START = "<!-- stats:start -->";
const END = "<!-- stats:end -->";
const NONE = "No testnet chaos run has been recorded yet.";

/** The text that goes between the markers, from a finished chaos report. */
export function statsText(data, reportName) {
  if (data.dryRun) throw new Error("this is a dry run: it proves nothing about testnet");
  if (!data.finishedAt || !["PASS", "FAIL"].includes(data.result) || data.error) throw new Error("this run did not finish");
  if (data.result === "PASS" && judge({ ...data, unexpected: [] }).result !== "PASS") throw new Error("the report contradicts itself");
  // The README has the limits in one place, its own section, and PayOnce's own result in its first table. It names the naive sender in its own words.
  const text = headline(data).split("\n").filter((l) => !/^(Documented limit|\*\*PayOnce: )/.test(l)).join("\n").replace(/a deliberately naive example \([^)]*\)/, "our deliberately naive sender");
  return `${text}\n\nResult: ${data.result}. Report: [${reportName}](evidence/reports/${reportName}).`;
}

export function withStats(readme, data, reportName) {
  const [start, end] = [readme.indexOf(START), readme.indexOf(END)];
  if (start < 0 || end < start) throw new Error("the README has no place for the stats");
  const text = statsText(data, reportName);
  return `${readme.slice(0, start + START.length)}\n${text.replace(/\n+/g, "\n\n")}\n${readme.slice(end)}`;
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

/** The documents with generated blocks, and what fills each block. Links are written for the root, and moved for docs/. */
const DOCS = {
  "README.md": { badges, look: lookLine, sofar: soFarTable, box: boxTable, criteria: criteriaTable, kill: killProof, token: tokenLine, market: marketText, findings, verify: verifyOutput, limit: limitLine, kills: killsLine, tests: testsTable, attacks: shortAttacksTable },
  "JUDGES.md": { look: lookLine, box: (root) => boxTable(root, true), criteria: criteriaTable, demo: demoLine, token: tokenLine },
  "hackathon.md": { criteria: criteriaTable },
  "docs/CLAIMS.md": { receipts: receiptsTable },
  "docs/SECURITY-LAB.md": { attacks: attacksTable },
  "docs/market-evidence.md": { scan: scanText },
};
const fromDocs = (text) => text.replace(/\]\((?!https?:|#)/g, "](../");
/** The generated text links to headings of the README. In another document the link needs the file's name. */
const toReadme = (text) => text.replaceAll("](#", "](README.md#");

/** One of the documents with all its generated blocks filled. */
export function fillAll(text, doc = "README.md", evidence = join(ROOT, "evidence")) {
  if (doc === "README.md") {
    const latest = latestReport(join(evidence, "reports"));
    if (!latest) throw new Error(NONE);
    text = withStats(text, latest.data, latest.name);
  }
  const place = doc.startsWith("docs/") ? fromDocs : doc === "README.md" ? (made) => made : toReadme;
  for (const [name, make] of Object.entries(DOCS[doc])) text = fill(text, name, place(make(evidence)));
  return text;
}

if (import.meta.main) {
  try {
    const check = process.argv.includes("--check");
    for (const doc of Object.keys(DOCS)) {
      const old = readFileSync(join(ROOT, doc), "utf8").replaceAll("\r\n", "\n");
      const text = fillAll(old, doc);
      if (!check) writeFileSync(join(ROOT, doc), text);
      else if (text !== old) throw new Error(`${doc} is not what evidence/ says. Run: npm run stats`);
      console.log(`${doc}: ${check ? "every generated block is what evidence/ says" : "generated blocks filled"}`);
    }
  } catch (e) {
    console.error(`stats: ${e.message}`);
    process.exitCode = 2;
  }
}
