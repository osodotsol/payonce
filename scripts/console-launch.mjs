// What console:dry-run and console:testnet share: a new payer, new people to pay, the list as a CSV file, and the payout
// console's process, which is started again when it is killed. The payer's key is only in this process and in the console's.

import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Keypair, Networks } from "@stellar/stellar-sdk";
import { createAccounts, friendbotAccount } from "../chaos/accounts.mjs";

const RESTART_MS = 4000;

/** `wanted` if nobody uses it, and otherwise any free port. */
export function freePort(wanted) {
  const free = (port) => new Promise((resolve) => {
    const probe = createServer().once("error", () => resolve(null)).listen(port, "127.0.0.1", () => {
      const found = probe.address().port;
      probe.close(() => resolve(found));
    });
  });
  return free(wanted).then((port) => port ?? free(0));
}

export const csvOf = (people) => ["id,name,address,amount", ...people.map((p) => [p.id, p.name, p.address, p.amount].join(","))].join("\n");

/**
 * @param {{ client: import("payonce").RpcClient, friendbotUrl?: string, people: { id: string, name: string, amount: string }[], file?: string, env: Record<string, string>, onStop?: () => Promise<void> }} o
 *   `file` is where the list goes; without it, next to the console's data in a temporary folder.
 */
export async function launchConsole({ client, friendbotUrl, people, file, env, pollMs, onStop = async () => {} }) {
  const data = mkdtempSync(join(tmpdir(), "payonce-console-"));
  const payer = await friendbotAccount(friendbotUrl);
  console.log(`payer made: ${payer.publicKey()}`);
  const list = people.map((p) => ({ ...p, address: Keypair.random().publicKey() }));
  const [made] = await createAccounts({ client, funder: payer, ...(pollMs && { pollMs }) }, list.map(({ address }) => ({ address, amount: "10" })));
  console.log(`accounts of ${list.length} people created: ${made}`);
  const csv = file ?? join(data, "payees.csv");
  mkdirSync(join(csv, ".."), { recursive: true });
  writeFileSync(csv, csvOf(list), { flag: "wx" });
  console.log(`payout list to load: ${csv}`);
  const port = String(await freePort(Number(process.env.PORT || 4180)));

  let stopping = false;
  let child;
  const start = () => {
    child = spawn(process.execPath, [fileURLToPath(new URL("../apps/console/server.mjs", import.meta.url))], {
      env: { ...process.env, NETWORK_PASSPHRASE: Networks.TESTNET, PAYER_SECRET: payer.secret(), CONSOLE_DATA: data, CONSOLE_DRY_RUN: "", ...env, PORT: port },
      stdio: ["ignore", "inherit", "inherit"],
    });
    console.log(`console process: ${child.pid}`);
    child.once("exit", (code) => {
      if (stopping || code === 2) return void onStop().then(() => process.exit(code ?? 0));
      console.log("the console's process is gone; starting it again in 4 seconds");
      setTimeout(start, RESTART_MS);
    });
  };
  start();
  for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => {
    stopping = true;
    child.kill();
  });
}
