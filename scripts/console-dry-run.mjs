// The payout console on a pretend ledger: no network, no real key. For looking at it, never as proof.
// Command: npm run console:dry-run
// Proves: nothing about testnet; it shows the console paying a list and going on after its process is killed.
//
// Kill the console's process (its PID is printed) while it pays. This script starts it again.

import { spawn } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Keypair, Networks, rpc } from "@stellar/stellar-sdk";
import { RpcClient } from "payonce";
import { createAccounts, friendbotAccount } from "../chaos/accounts.mjs";
import { DRY_RUN, startDryRun } from "../chaos/dry-run.mjs";

const PAYEES = 20;
const port = process.env.PORT || "4180";
console.log(DRY_RUN);
const world = await startDryRun(Number(process.env.DRY_LEDGER_MS || 1500));
const data = mkdtempSync(join(tmpdir(), "payonce-console-"));

const payer = await friendbotAccount(world.url);
const client = new RpcClient({ rpcUrl: world.url, networkPassphrase: Networks.TESTNET, server: new rpc.Server(world.url, { allowHttp: true }) });
const payees = Array.from({ length: PAYEES }, () => Keypair.random().publicKey());
await createAccounts({ client, funder: payer, pollMs: 100 }, payees.map((address) => ({ address, amount: "10" })));
const list = join(data, "payees.csv");
writeFileSync(list, ["id,name,address,amount", ...payees.map((address, i) => `dry-run:payee-${i + 1},Payee ${i + 1},${address},${i + 1}.50`)].join("\n"));
console.log(`payout list to load: ${list}`);

let stopping = false;
let child;
function start() {
  child = spawn(process.execPath, [fileURLToPath(new URL("../apps/console/server.mjs", import.meta.url))], {
    env: { ...process.env, NETWORK_PASSPHRASE: Networks.TESTNET, PAYER_SECRET: payer.secret(), RECEIPT_CONTRACT: "", RPC_URL: world.url, CONSOLE_DATA: data, CONSOLE_DRY_RUN: "1", PORT: port, POLL_MS: "300", LOCK_TTL_MS: "3000" },
    stdio: ["ignore", "inherit", "inherit"],
  });
  console.log(`console process: ${child.pid}`);
  child.once("exit", (code) => {
    if (stopping || code === 2) return void world.stop().then(() => process.exit(code ?? 0));
    console.log("the console's process is gone; starting it again in 4 seconds");
    setTimeout(start, 4000);
  });
}
start();
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => {
  stopping = true;
  child.kill();
});
