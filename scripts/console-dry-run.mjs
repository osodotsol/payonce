// The payout console on a pretend ledger: no network, no real key. For looking at it, never as proof.
// Command: npm run console:dry-run
// Proves: nothing about testnet; it shows the console paying a list and going on after its process is killed.
//
// Kill the console's process (its PID is printed) while it pays. This script starts it again.

import { Networks, rpc } from "@stellar/stellar-sdk";
import { RpcClient } from "payonce";
import { DRY_RUN, startDryRun } from "../chaos/dry-run.mjs";
import { launchConsole } from "./console-launch.mjs";

const PEOPLE = Number(process.env.DRY_PEOPLE || 20);
console.log(DRY_RUN);
const world = await startDryRun(Number(process.env.DRY_LEDGER_MS || 1500));
console.log(`pretend ledger: ${world.url}`);
await launchConsole({
  client: new RpcClient({ rpcUrl: world.url, networkPassphrase: Networks.TESTNET, server: new rpc.Server(world.url, { allowHttp: true }) }),
  friendbotUrl: world.url,
  pollMs: 100,
  people: Array.from({ length: PEOPLE }, (_, i) => ({ id: `dry-run:payee-${i + 1}`, name: `Payee ${i + 1}`, amount: `${i + 1}.50` })),
  // Classic mode, unless it stands in for console:testnet, which pays through a receipt contract.
  env: { RECEIPT_CONTRACT: process.env.DRY_RECEIPT_CONTRACT ?? "", RPC_URL: world.url, HORIZON_URL: world.url, CONSOLE_DRY_RUN: "1", POLL_MS: "300", LOCK_TTL_MS: "3000" },
  onStop: () => world.stop(),
});
