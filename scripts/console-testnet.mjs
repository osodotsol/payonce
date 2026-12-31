// The payout console on Stellar testnet, with nothing to set up: a new payer from Friendbot, 10 new people to pay, and
// their list as a CSV file on the Desktop. Receipt mode, with our receipt contract: it takes any payer, who only has to
// sign for its own payments.
// Command: npm run console:testnet
// Proves: nothing by itself; scripts/live/console-testnet.mjs records a run of it, killed in the middle.
//
// The payer's key is only in memory. Once this window is closed, that payer and what is unfinished are gone. Test money only.

import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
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

const run = new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-");
console.log("Stellar testnet. Test money only. Making a payer and 10 people to pay, which takes about half a minute.");
await launchConsole({
  client: new RpcClient({ rpcUrl: RPC_URL, networkPassphrase: Networks.TESTNET }),
  people: NAMES.map((name, i) => ({ id: `payroll-${run}:${name.toLowerCase()}`, name, amount: `${i + 1}.25` })),
  file: join(process.env.CONSOLE_LIST_DIR || desktop(), `payonce-payouts-${run}.csv`),
  env: { RECEIPT_CONTRACT, RPC_URL, HORIZON_URL: "" },
});
console.log("Open the address above, choose the CSV file and press Pay all. To see a crash, stop the console's process while it pays:");
console.log("  Stop-Process -Id <console process> -Force     (kill -9 on Linux and macOS)");
