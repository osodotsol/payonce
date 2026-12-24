// The live chaos run. See chaos/run.mjs for what it does and chaos/scenarios for the faults.
// Command: node scripts/live/chaos.mjs --quick
// Proves: Counts from Horizon alone how often a naive sender and PayOnce (classic and receipt) paid each recipient under seeded faults; pass rules in evidence/PROTOCOL-chaos.txt.

import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { Keypair, StrKey } from "@stellar/stellar-sdk";
import { checkSetup, openWorld } from "../../chaos/launch.mjs";
import { FLAGS, RECEIPT_CONTRACT, chaosOptions, rerunFlags } from "../../chaos/run.mjs";
import { SCENARIOS } from "../../chaos/scenarios/scenarios.mjs";

const HELP = `
chaos: makes the same payments under the same seeded faults with three senders: a deliberately naive
example (not any named project's code), PayOnce in classic mode and PayOnce in receipt mode. Then
counts from Horizon alone how often each payment landed.

${Object.entries(SCENARIOS).map(([id, s]) => `  ${id.padEnd(4)} ${s.title}`).join("\n")}

Environment:
  PAYER_SECRET      secret key of a funded testnet account, which pays for throwaway accounts. Never
                    printed or written.
  RECEIPT_CONTRACT  the receipt contract (C...); its ID is in evidence/receipt-contract-token.md.

Options:
  --payments N      payments per scenario and sender (100; 20 with --quick)
  --payers N        accounts paying at the same time, per sender (10; 20 with --quick)
  --scenarios A,B   which ones to run (all; S1,S5b with --quick)
  --seed TEXT       picks which calls are hit (20261225)
  --quick           the small set
  --dry-run         a fake ledger on this machine: no network, no environment, no proof

Run from the repo root, after npm run build:  node scripts/live/chaos.mjs --quick
Writes evidence/reports/chaos-<timestamp>.md, .json and .manifest.json after every scenario, so a run
that is stopped keeps what it has. Ends with PASS or FAIL. PASS means PayOnce made every payment exactly
once in every scenario except S5c, the documented limit. Do not use the payer account elsewhere meanwhile.
`;

let world;
try {
  const { values } = parseArgs({ options: { ...FLAGS, "dry-run": { type: "boolean" }, help: { type: "boolean", short: "h" } } });
  if (values.help) {
    console.log(HELP.trim());
  } else {
    const dry = values["dry-run"] === true;
    const options = chaosOptions(values);
    checkSetup();
    const { funder, receiptContract } = dry ? { funder: Keypair.random(), receiptContract: RECEIPT_CONTRACT } : readEnv();
    world = await openWorld({ dry, outDir: fileURLToPath(new URL("../../evidence/reports/", import.meta.url)) });
    const command = `node scripts/live/chaos.mjs ${rerunFlags(options)}${dry ? " --dry-run" : ""}`;
    const { passed } = await world.run({
      name: "chaos", funder, receiptContract, options, command,
      proves: "Counts from Horizon alone how often a naive sender and PayOnce (classic and receipt) paid each recipient under seeded faults; pass rules in evidence/PROTOCOL-chaos.txt.",
      evidenceRoot: fileURLToPath(new URL("../../evidence/", import.meta.url)),
    });
    process.exitCode = passed ? 0 : 1;
  }
} catch (e) {
  console.error(`chaos: ${e.message}`);
  process.exitCode = 2;
} finally {
  await world?.close();
}

/** Error messages name variables, never values. */
function readEnv() {
  const secret = process.env.PAYER_SECRET?.trim();
  const receiptContract = process.env.RECEIPT_CONTRACT?.trim();
  const missing = [!secret && "PAYER_SECRET", !receiptContract && "RECEIPT_CONTRACT"].filter(Boolean);
  if (missing.length) throw new Error(`missing environment variable: ${missing.join(", ")} (see --help)`);
  if (!StrKey.isValidEd25519SecretSeed(secret)) throw new Error("PAYER_SECRET is not a valid Stellar secret key");
  if (!StrKey.isValidContract(receiptContract)) throw new Error("RECEIPT_CONTRACT is not a valid contract address (C...)");
  return { funder: Keypair.fromSecret(secret), receiptContract };
}
