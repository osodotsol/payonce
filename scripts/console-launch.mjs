// What console:dry-run and console:testnet share: a new payer, new people to pay, the list as a CSV file, and the payout
// console's process, which is started again when it is killed. The payer's key is in this process and the console's; if the run
// has a folder to go on from, also in the .env.local there, which git ignores. It is never printed.

import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseEnv } from "node:util";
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
 *   `folder` keeps the run, so that `restart`, the command to go on with it, can be printed. If the folder holds a run already,
 *   that run goes on: the same payer, list and store, and no new account.
 */
export async function launchConsole({ client, friendbotUrl, people, file, folder, restart, env, pollMs, onStop = async () => {} }) {
  const data = folder ?? mkdtempSync(join(tmpdir(), "payonce-console-"));
  const payer = folder && existsSync(join(folder, KEY_FILE)) ? goOn(folder) : await begin({ data, client, friendbotUrl, people, file, keep: Boolean(folder), pollMs });
  if (restart) console.log(`to go on with this run after Ctrl+C: ${restart}`);
  await keepRunning({ data, payer, restart, env, onStop });
}

const KEY_FILE = ".env.local";
const LIST_FILE = "list-path.txt";

/** The payer of an earlier run. Its store and its list are in the same folder, where the console finds them. */
function goOn(folder) {
  const payer = Keypair.fromSecret(parseEnv(readFileSync(join(folder, KEY_FILE), "utf8")).PAYER_SECRET);
  console.log(`going on with the earlier run. payer: ${payer.publicKey()}`);
  console.log(`its payout list: ${readFileSync(join(folder, LIST_FILE), "utf8")}`);
  return payer;
}

async function begin({ data, client, friendbotUrl, people, file, keep, pollMs }) {
  const payer = await friendbotAccount(friendbotUrl);
  console.log(`payer made: ${payer.publicKey()}`);
  const list = people.map((p) => ({ ...p, address: Keypair.random().publicKey() }));
  const [made] = await createAccounts({ client, funder: payer, ...(pollMs && { pollMs }) }, list.map(({ address }) => ({ address, amount: "10" })));
  console.log(`accounts of ${list.length} people created: ${made}`);
  const csv = file ?? join(data, "payees.csv");
  mkdirSync(join(csv, ".."), { recursive: true });
  writeFileSync(csv, csvOf(list), { flag: "wx" });
  // Last, so that a folder with a key always has its accounts and its list. A throwaway testnet key, for this user only.
  if (keep) {
    mkdirSync(data, { recursive: true });
    writeFileSync(join(data, LIST_FILE), csv);
    writeFileSync(join(data, KEY_FILE), `PAYER_SECRET=${payer.secret()}\n`, { flag: "wx", mode: 0o600 });
  }
  console.log(`payout list to load: ${csv}`);
  return payer;
}

async function keepRunning({ data, payer, restart, env, onStop }) {
  const port = String(await freePort(Number(process.env.PORT || 4180)));

  let stopping = false;
  let child;
  const end = (code) => {
    if (restart) console.log(`stopped. To go on with the same payer, list and store: ${restart}`);
    return onStop().then(() => process.exit(code));
  };
  const start = () => {
    if (stopping) return;
    child = spawn(process.execPath, [fileURLToPath(new URL("../apps/console/server.mjs", import.meta.url))], {
      env: { ...process.env, NETWORK_PASSPHRASE: Networks.TESTNET, PAYER_SECRET: payer.secret(), CONSOLE_DATA: data, CONSOLE_DRY_RUN: "", ...env, PORT: port },
      stdio: ["ignore", "inherit", "inherit"],
    });
    console.log(`console process: ${child.pid}`);
    child.once("exit", (code) => {
      if (stopping || code === 2) return void end(code === 2 ? 2 : 0);
      console.log("the console's process is gone; starting it again in 4 seconds");
      setTimeout(start, RESTART_MS);
    });
  };
  start();
  for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => {
    if (stopping) return;
    stopping = true;
    // Ctrl+C reaches the console too, which may be gone already.
    if (child.exitCode !== null || child.signalCode !== null) void end(0);
    else child.kill();
  });
}
