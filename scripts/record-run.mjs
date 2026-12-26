// Runs npm scripts side by side and keeps the full output of each in evidence/runs/.
// Command: npm run record -- test typecheck verify check-repo
// Proves: what our checks printed, when, on which commit and with which exit code.
//
// The files are written after the last check has ended, because the tests and verify read evidence/. Then the index
// and the checksums are made again. A failed check is kept like any other. If an output holds anything that looks
// like a secret, nothing at all is written.

import { execFileSync, spawn } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { checkFile } from "./check-repo.mjs";
import { writeSums } from "./evidence-sums.mjs";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const SECRET_NAME = /SECRET|TOKEN|PASSWORD|PASSPHRASE|PRIVATE|CREDENTIAL|API_?KEY/i;

/** What kinds of secrets a text holds. Says the kind, never the text. */
export function secretsIn(text, env = process.env) {
  const kinds = [];
  if (checkFile("output", () => text).some((p) => p.includes("secret key"))) kinds.push("a Stellar secret key");
  if (Object.entries(env).some(([name, value]) => SECRET_NAME.test(name) && value && value.length >= 8 && !/^(Test SDF|Public Global)/.test(value) && text.includes(value))) kinds.push("the value of a secret environment variable");
  if (/-----BEGIN [A-Z ]*PRIVATE KEY-----/.test(text)) kinds.push("a private key");
  if (/(?:\b|_)(bearer\s+|(token|secret|password|api_?key)["']?\s*[:=]\s*["']?)[\w./+-]{20,}/i.test(text)) kinds.push("a long value next to the word token, secret, password or key");
  if (/\b(gh[pousr]_\w{30,}|github_pat_\w{30,}|npm_\w{30,}|sk-[\w-]{20,}|AKIA[A-Z0-9]{16})\b/.test(text)) kinds.push("an access token");
  return kinds;
}

// eslint-disable-next-line no-control-regex -- colours and cursor moves, which are of no use in a file
const withoutColours = (text) => text.replace(/\u001b\[[0-9;?]*[A-Za-z]/g, "").replace(/\r\n?/g, "\n");

export function runText({ command, startedAt, seconds, exitCode, commit, changed, output }) {
  return [
    `date (UTC): ${startedAt}`, `command: ${command}`, `exit code: ${exitCode}`, `seconds: ${seconds}`,
    `commit: ${commit}${changed ? ", with changes that were not committed" : ""}`, `node: ${process.version}, ${process.platform}`,
    "", "--- full output, colours removed ---", "", withoutColours(output).trimEnd(), "",
  ].join("\n");
}

function runScript(name) {
  const startedAt = new Date().toISOString();
  const began = Date.now();
  return new Promise((done) => {
    // The npm that started this script; without a shell, so that a name cannot be a command.
    const child = spawn(process.execPath, [process.env.npm_execpath, "run", name], { cwd: ROOT, env: { ...process.env, NO_COLOR: "1", FORCE_COLOR: "0" }, stdio: ["ignore", "pipe", "pipe"] });
    const chunks = [];
    for (const stream of [child.stdout, child.stderr]) stream.on("data", (c) => chunks.push(c));
    child.once("close", (exitCode) => {
      const seconds = Math.round((Date.now() - began) / 1000);
      console.log(`${name}: exit code ${exitCode}, ${seconds} s`);
      done({ name, command: `npm run ${name}`, startedAt, seconds, exitCode, output: Buffer.concat(chunks).toString("utf8") });
    });
  });
}

async function main(names) {
  const known = Object.keys(JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")).scripts);
  const unknown = names.filter((n) => !known.includes(n));
  if (!names.length || unknown.length || !process.env.npm_execpath) {
    console.error(unknown.length ? `record: no such npm script: ${unknown.join(", ")}` : "usage: npm run record -- test typecheck verify check-repo");
    return 2;
  }
  const git = (...args) => execFileSync("git", args, { cwd: ROOT, encoding: "utf8" }).trim();
  const commit = git("rev-parse", "HEAD");
  const changed = git("status", "--porcelain") !== "";
  const runs = await Promise.all([...new Set(names)].map(runScript));
  const files = runs.map((r) => ({ ...r, file: `${r.startedAt.replace(/[:.]/g, "-")}-${r.name.replaceAll(":", "-")}.txt`, text: runText({ ...r, commit, changed }) }));
  const bad = files.flatMap((f) => secretsIn(f.text).map((kind) => `${f.name}: ${kind}`));
  if (bad.length) {
    bad.forEach((b) => console.error(`record: nothing was written. The output holds ${b}`));
    return 1;
  }
  const dir = join(ROOT, "evidence", "runs");
  mkdirSync(dir, { recursive: true });
  for (const f of files) {
    writeFileSync(join(dir, f.file), f.text, { flag: "wx" });
    console.log(`evidence/runs/${f.file}`);
  }
  console.log(`evidence/SHA256SUMS written (${writeSums().length} files)`);
  return runs.every((r) => r.exitCode === 0) ? 0 : 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) process.exitCode = await main(process.argv.slice(2));
