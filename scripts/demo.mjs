// npm run demo: the proof in one command, on testnet, with nothing to set up. Its accounts are made on the
// spot and their keys exist only in memory.
// Command: npm run demo
// Proves: Pays on testnet through lost replies (S1) and from two servers with separate stores in receipt mode (S5b), naive sender then PayOnce; counted from Horizon; pass rules in evidence/PROTOCOL-demo.txt.

import { execFile } from "node:child_process";
import { randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";
import { parseArgs, promisify } from "node:util";
import { FriendbotError, friendbotAccount } from "../chaos/accounts.mjs";
import { checkSetup, openWorld } from "../chaos/launch.mjs";
import { recipientLines } from "../chaos/report.mjs";
import { RECEIPT_CONTRACT, chaosOptions } from "../chaos/run.mjs";

const HELP = `
demo: pays people on Stellar testnet through a network that loses replies (S1), and from two servers
that do not know of each other (S5b). First with a deliberately naive sender (not any named project's
code), then with PayOnce. Then counts on the public ledger how often each person was paid.

Run from the repo root:  npm run demo
Needs no account and no key. Testnet only. Options (after "--"):
  --dry-run   a fake ledger on this machine: no network, no proof
Reports go to demo-reports/.
`;
/** Most of the demo is spent waiting for lost replies, so its client gives up sooner than the chaos run's. */
const TIMING = { timeoutMs: 2500 };
const CLI = fileURLToPath(new URL("../packages/payonce/dist/cli.js", import.meta.url));

/** The project's contract if it answers, otherwise a new one of our own: testnet is reset now and then. */
export async function findContract({ client, payer, deploy, say, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) }) {
  for (let attempt = 1; ; attempt++) {
    try {
      const receipt = await client(RECEIPT_CONTRACT).readReceipt(payer, randomBytes(32));
      if (receipt !== null) throw new Error("the receipt contract has a receipt for a key nobody used");
      say(`receipt contract ${RECEIPT_CONTRACT} is alive`);
      return RECEIPT_CONTRACT;
    } catch (e) {
      // Only this says that it is not there. Anything else is an outage, and a new contract would not help.
      if (/Error\(Storage, MissingValue\)/.test(e.message)) break;
      if (attempt === 10) throw new Error(`the receipt contract does not answer: ${e.message}`, { cause: e });
      await sleep(2000);
    }
  }
  say("the project's receipt contract is gone: deploying a new one");
  const contract = /receipt contract: (C[A-Z2-7]{55})/.exec(await deploy())?.[1];
  if (!contract) throw new Error("the deployment did not report a contract");
  say(`receipt contract ${contract} deployed`);
  return contract;
}

/** Exit code for a failure: 1 when Friendbot could not fund the demo, 2 for anything else. */
export const exitCode = (e) => (e instanceof FriendbotError ? 1 : 2);

async function main() {
  const { values } = parseArgs({ options: { "dry-run": { type: "boolean" }, help: { type: "boolean", short: "h" } } });
  if (values.help) return console.log(HELP.trim());
  checkSetup();
  const dry = values["dry-run"] === true;
  const world = await openWorld({ dry, outDir: fileURLToPath(new URL("../demo-reports/", import.meta.url)) });
  try {
    console.log(dry ? "dry run on this machine" : "Stellar testnet; this takes a few minutes");
    // Exactly one Friendbot call (retried on failure, same address). Every other account is funded from
    // this one by createAccount operations in multi-operation transactions (chaos/accounts.mjs).
    const funder = await friendbotAccount(world.friendbotUrl);
    console.log(`Friendbot funded ${funder.publicKey()}`);
    const receiptContract = await findContract({
      client: world.client, payer: funder.publicKey(), say: console.log,
      // The key goes to our own CLI through its environment, never on the command line.
      deploy: async () => (await promisify(execFile)(process.execPath, [CLI, "deploy-receipt", "--network", "testnet"], { env: { ...process.env, PAYER_SECRET: undefined, PAYONCE_SECRET: funder.secret() } })).stdout,
    });
    const { passed } = await world.run({
      name: "demo", funder, receiptContract, options: chaosOptions({ quick: true }), timing: TIMING,
      command: `npm run demo${dry ? " -- --dry-run" : ""}`, more: recipientLines,
      proves: "Pays on testnet through lost replies (S1) and from two servers with separate stores in receipt mode (S5b), naive sender then PayOnce; counted from Horizon; pass rules in evidence/PROTOCOL-demo.txt.",
    });
    process.exitCode = passed ? 0 : 1;
  } finally {
    await world.close();
  }
}

if (import.meta.main) {
  try {
    await main();
  } catch (e) {
    if (e instanceof FriendbotError) {
      console.error(`demo: ${e.message}. Friendbot funds the demo's only account; testnet may be busy or reset. Try again in a few minutes.`);
    } else {
      console.error(`demo: ${e.message}`);
    }
    process.exitCode = exitCode(e);
  }
}
