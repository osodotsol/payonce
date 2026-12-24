// Copies the headline of a finished testnet chaos run into the README, so that nobody types its figures.
// Usage: node scripts/readme-headline.mjs docs/proof/reports/chaos-<timestamp>.json

import { readFileSync, writeFileSync } from "node:fs";
import { basename } from "node:path";
import { headline, judge } from "../chaos/report.mjs";

const START = "<!-- chaos-headline:start -->";
const END = "<!-- chaos-headline:end -->";

export function withHeadline(readme, data, reportName) {
  if (data.dryRun) throw new Error("this is a dry run: it proves nothing about testnet");
  if (!data.finishedAt || !["PASS", "FAIL"].includes(data.result) || data.error) throw new Error("this run did not finish");
  if (data.result === "PASS" && judge({ ...data, unexpected: [] }).result !== "PASS") throw new Error("the report contradicts itself");
  const [start, end] = [readme.indexOf(START), readme.indexOf(END)];
  if (start < 0 || end < start) throw new Error("the README has no place for the headline");
  const text = `${headline(data)}\nResult: ${data.result}. Report: [${reportName}](docs/proof/reports/${reportName}).`;
  return `${readme.slice(0, start + START.length)}\n${text.replaceAll("\n", "\n\n")}\n${readme.slice(end)}`;
}

if (import.meta.main) {
  try {
    const file = process.argv[2];
    if (!file?.endsWith(".json")) throw new Error("usage: node scripts/readme-headline.mjs docs/proof/reports/chaos-<timestamp>.json");
    const readme = new URL("../README.md", import.meta.url);
    writeFileSync(readme, withHeadline(readFileSync(readme, "utf8"), JSON.parse(readFileSync(file, "utf8")), basename(file).replace(/json$/, "md")));
    console.log("README.md updated");
  } catch (e) {
    console.error(`readme-headline: ${e.message}`);
    process.exitCode = 2;
  }
}
