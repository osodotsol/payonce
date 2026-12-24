// Writes evidence/SHA256SUMS: the SHA-256 of every file under evidence/ except SHA256SUMS itself.
// Refreshes the generated index (README.md) and cost table (COSTS.md) first, so the sums cover them.
// Command: npm run evidence:sums
// Proves: every evidence file is unchanged since the sums were written.

import { createHash } from "node:crypto";
import { readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { writeCosts } from "./cost-table.mjs";
import { writeIndex } from "./evidence-index.mjs";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const EVIDENCE = join(ROOT, "evidence");

function walk(dir, base = dir) {
  const out = [];
  for (const name of readdirSync(dir).sort()) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) out.push(...walk(full, base));
    else out.push(relative(base, full).split("\\").join("/"));
  }
  return out;
}

export function sha256(file) {
  return createHash("sha256").update(readFileSync(file)).digest("hex");
}

/** Refresh the generated files, then write SHA256SUMS. Returns the file list. */
export function writeSums(evidenceRoot = EVIDENCE) {
  writeIndex(evidenceRoot);
  writeCosts(evidenceRoot);
  const files = walk(evidenceRoot).filter((f) => f !== "SHA256SUMS");
  const lines = files.map((rel) => `${sha256(join(evidenceRoot, rel))}  ${rel}`);
  writeFileSync(join(evidenceRoot, "SHA256SUMS"), `${lines.join("\n")}\n`);
  return files;
}

if (import.meta.main) {
  try {
    const files = writeSums();
    console.log(`evidence/SHA256SUMS written (${files.length} files)`);
  } catch (e) {
    console.error(`evidence:sums: ${e.message}`);
    process.exitCode = 2;
  }
}
