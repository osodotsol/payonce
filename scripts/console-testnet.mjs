// The payout console on Stellar testnet, with nothing to set up: a new payer from Friendbot, 10 new people to pay, and
// their list as a CSV file on the Desktop. Receipt mode, with our receipt contract: it takes any payer, who only has to
// sign for its own payments.
// Command: npm run console:testnet
// To go on with a run after Ctrl+C: npm run console:testnet <its name>; the command is printed at the start.
// Proves: nothing by itself; scripts/live/console-testnet.mjs records a run of it, killed in the middle.
//
// The run is kept in console-data/testnet-<name>/, which git ignores: the store, the list's progress, and the throwaway payer's
// key in .env.local. Delete the folder when you are done. Test money only.

import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Networks } from "@stellar/stellar-sdk";
import { RpcClient } from "payonce";
import { RECEIPT_CONTRACT } from "../chaos/run.mjs";
import { launchConsole } from "./console-launch.mjs";

const RPC_URL = "https://soroban-testnet.stellar.org";
const NAMES = ["Ada", "Ben", "Chidi", "Dora", "Emeka", "Farah", "Grace", "Hugo", "Ines", "Jonas"];

/** The Desktop, which Windows may keep in another place, or the home folder if there is none. */
function desktop() {
  if (process.platform === "win32") {
    try {
      const found = execFileSync("powershell", ["-NoProfile", "-Command", "[Environment]::GetFolderPath('Desktop')"], { encoding: "utf8" }).trim();
      if (existsSync(found)) return found;
    } catch {
      // Then the usual place.
    }
  }
  const usual = join(homedir(), "Desktop");
  return existsSync(usual) ? usual : homedir();
}

const earlier = process.argv[2];
const run = earlier ?? new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-");
const folder = fileURLToPath(new URL(`../console-data/testnet-${run}`, import.meta.url));
if (earlier && (!/^[\d-]+$/.test(earlier) || !existsSync(join(folder, ".env.local")))) {
  console.error(`there is no run called "${earlier}" in console-data/. Start a new one: npm run console:testnet`);
  process.exit(2);
}
console.log(`Stellar testnet. Test money only.${earlier ? "" : " Making a payer and 10 people to pay, which takes about half a minute."}`);
await launchConsole({
  client: new RpcClient({ rpcUrl: RPC_URL, networkPassphrase: Networks.TESTNET }),
  people: NAMES.map((name, i) => ({ id: `payroll-${run}:${name.toLowerCase()}`, name, amount: `${i + 1}.25` })),
  file: join(process.env.CONSOLE_LIST_DIR || desktop(), `payonce-payouts-${run}.csv`),
  folder,
  restart: `npm run console:testnet ${run}`,
  env: { RECEIPT_CONTRACT, RPC_URL, HORIZON_URL: "" },
});
if (earlier) console.log("Open the address. A list that was being paid goes on by itself; otherwise choose the CSV file and press Pay all.");
else console.log("Open the address, choose the CSV file and press Pay all. To see a restart, press Ctrl+C while it pays, then run the command above.");
