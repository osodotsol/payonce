// Generates evidence/COSTS.md from the evidence files themselves: Horizon's fee_charged for every
// transaction recorded in the reports, plus the measured deploy, upload and blocked-duplicate costs.
// No estimates: every number is read from a file in evidence/, and each row names that file.
// Command: npm run evidence:costs
// Proves: every cost figure in the docs comes from a recorded transaction or CLI measurement.

import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const EVIDENCE = join(ROOT, "evidence");

const list = (root, dir, re) => {
  const full = join(root, dir);
  return existsSync(full) ? readdirSync(full).filter((f) => re.test(f)).sort().map((f) => (dir ? `${dir}/${f}` : f)) : [];
};
const jsonFiles = (root, dir) => list(root, dir, /\.json$/).filter((f) => !f.endsWith(".manifest.json"));

/** Every transaction with a fee Horizon reported, deduplicated by hash. */
export function collectTransactions(evidenceRoot = EVIDENCE) {
  const seen = new Map();
  const add = (hash, fee, source, extra = {}) => {
    if (!hash || fee === undefined || fee === null) return;
    if (!seen.has(hash)) seen.set(hash, { hash, feeCharged: String(fee), sources: [], ...extra });
    const row = seen.get(hash);
    if (!row.sources.includes(source)) row.sources.push(source);
    if (row.ledger === undefined && extra.ledger !== undefined) row.ledger = extra.ledger;
    if (row.outcome === undefined && extra.outcome !== undefined) row.outcome = extra.outcome;
  };
  const base = (rel) => join(evidenceRoot, rel);
  // Live reports: Horizon's transaction reads recorded by the script.
  for (const rel of list(evidenceRoot, "live", /\.json$/)) {
    const data = JSON.parse(readFileSync(base(rel), "utf8"));
    for (const r of data.horizonReads ?? []) {
      if (r.transaction && r.response?.fee_charged !== undefined) {
        add(r.transaction, r.response.fee_charged, rel, {
          ledger: r.response.ledger,
          outcome: r.response.successful === true ? "SUCCESS" : r.response.successful === false ? "FAILED" : undefined,
        });
      }
    }
  }
  // Horizon operation records: every operation carries its transaction's fee_charged.
  for (const rel of list(evidenceRoot, "", /^horizon-operations.*\.json$/)) {
    const data = JSON.parse(readFileSync(base(rel), "utf8"));
    for (const r of data.records ?? []) {
      const tx = r.transaction ?? {};
      add(r.transaction_hash, tx.fee_charged, rel, {
        ledger: tx.ledger,
        outcome: r.transaction_successful === undefined ? undefined : r.transaction_successful ? "SUCCESS" : "FAILED",
      });
    }
  }
  // CLI deploy record.
  if (existsSync(base("cli-deploy-receipt.json"))) {
    const tx = JSON.parse(readFileSync(base("cli-deploy-receipt.json"), "utf8")).transaction ?? {};
    add(tx.hash, tx.fee_charged, "cli-deploy-receipt.json", { ledger: tx.ledger, outcome: tx.successful ? "SUCCESS" : "FAILED" });
  }
  // Chaos / demo reports: every transaction the run recorded, with the fee the audit read from Horizon.
  for (const rel of ["reports", "demo"].flatMap((dir) => jsonFiles(evidenceRoot, dir))) {
    const data = JSON.parse(readFileSync(base(rel), "utf8"));
    for (const s of data.scenarios ?? []) {
      for (const run of s.runs ?? []) {
        for (const t of run.transactions ?? []) {
          if (t.feeCharged === undefined || t.feeCharged === null) continue;
          add(t.hash, t.feeCharged, rel, { ledger: t.ledger, outcome: t.outcome?.startsWith("paid") ? "SUCCESS" : "FAILED" });
        }
      }
    }
  }
  return [...seen.values()];
}

/** Numbers measured with the Stellar CLI or recorded in a live report, read from the files. */
function measuredCosts(evidenceRoot = EVIDENCE) {
  const rows = [];
  const read = (rel) => readFileSync(join(evidenceRoot, rel), "utf8");
  const contract = read("receipt-contract-token.md");
  const contractTx = (label) => new RegExp(`- ${label} transaction: \`([0-9a-f]{64})\``).exec(contract)?.[1];
  const charged = (row) => {
    const line = contract.split("\n").find((l) => l.startsWith(`| ${row}`));
    return line ? /\*\*([\d,]+)\*\*/.exec(line)?.[1]?.replaceAll(",", "") : undefined;
  };
  const upload = charged("Upload the wasm");
  const deploy = charged("Deploy the instance");
  if (upload) rows.push({ step: "Upload the wasm (once per wasm)", stroops: upload, source: "receipt-contract-token.md", tx: contractTx("Upload") });
  if (deploy) rows.push({ step: "Deploy the contract instance", stroops: deploy, source: "receipt-contract-token.md", tx: contractTx("Deploy") });

  const cli = read("cli-deploy-receipt.md");
  const cliFee = /charged ([\d,]+) stroops/.exec(cli)?.[1]?.replaceAll(",", "");
  const cliTx = /transaction `([0-9a-f]{64})`/.exec(cli)?.[1];
  if (cliFee) rows.push({ step: "Deploy via `payonce deploy-receipt` (wasm already installed)", stroops: cliFee, source: "cli-deploy-receipt.md", tx: cliTx });

  const costs = read("testnet-costs.md");
  const payFee = /Fee charged: \*\*([\d,]+)\*\*/.exec(costs.split("## One receipt `pay`")[1] ?? "")?.[1]?.replaceAll(",", "");
  const payTx = /- Transaction: `([0-9a-f]{64})`/.exec(costs.split("## One receipt `pay`")[1] ?? "")?.[1];
  if (payFee) rows.push({ step: "One receipt `pay` (M0 contract, includes the 1 XLM transfer)", stroops: payFee, source: "testnet-costs.md", tx: payTx });

  for (const rel of list(evidenceRoot, "live", /^race-receipt-.*\.json$/)) {
    const blocked = JSON.parse(readFileSync(join(evidenceRoot, rel), "utf8")).observations?.["the blocked duplicate"];
    if (blocked?.feeCharged) {
      rows.push({ step: "Blocked duplicate (`invokeHostFunctionTrapped`)", stroops: String(blocked.feeCharged), source: rel, tx: blocked.hash });
    }
  }
  return rows;
}

export function buildCosts(evidenceRoot = EVIDENCE) {
  const txs = collectTransactions(evidenceRoot);
  const measured = measuredCosts(evidenceRoot);
  const rows = txs
    .sort((a, b) => Number(a.ledger ?? 0) - Number(b.ledger ?? 0) || a.hash.localeCompare(b.hash))
    .map((t) => `| \`${t.hash}\` | ${t.ledger ?? "—"} | ${t.outcome ?? "—"} | ${Number(t.feeCharged).toLocaleString("en-US")} | ${t.sources.map((s) => `[${s}](${s})`).join(", ")} |`);
  const measuredRows = measured.map((m) => `| ${m.step} | ${Number(m.stroops).toLocaleString("en-US")} | ${m.tx ? `\`${m.tx}\`` : "—"} | [${m.source}](${m.source}) |`);
  const totalFees = txs.reduce((n, t) => n + BigInt(t.feeCharged), 0n);
  return [
    "# Testnet costs (generated)",
    "",
    "Generated by `scripts/cost-table.mjs` from the files in `evidence/`. No estimates: every figure is read",
    "from Horizon's `fee_charged` of a recorded transaction, or from a measured CLI cost in an evidence file.",
    "",
    "## Horizon `fee_charged` of every transaction in the reports",
    "",
    `${txs.length} distinct transactions, ${totalFees.toLocaleString("en-US")} stroops in all (1 XLM = 10,000,000 stroops).`,
    "",
    "| Transaction | Ledger | Outcome | fee_charged (stroops) | Recorded in |",
    "| --- | --- | --- | --- | --- |",
    ...rows,
    "",
    "## Measured one-off costs",
    "",
    "| Step | Charged (stroops) | Transaction | Source |",
    "| --- | --- | --- | --- |",
    ...measuredRows,
    "",
  ].join("\n");
}

export function writeCosts(evidenceRoot = EVIDENCE) {
  writeFileSync(join(evidenceRoot, "COSTS.md"), buildCosts(evidenceRoot));
}

if (import.meta.main) {
  try {
    writeCosts();
    console.log("evidence/COSTS.md written");
  } catch (e) {
    console.error(`evidence:costs: ${e.message}`);
    process.exitCode = 2;
  }
}
