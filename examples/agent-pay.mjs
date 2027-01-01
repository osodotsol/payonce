// An AI agent's tool call, repeated. The MCP server pays once. Stellar testnet, no key needed.
// Command: npm run example:agent
// No AI model takes part: this script is the MCP client, and repeats one call as an agent would after a lost answer.

import { mkdtempSync, rmSync } from "node:fs";
import { setDefaultAutoSelectFamilyAttemptTimeout } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { Networks } from "@stellar/stellar-sdk";
import { RpcClient } from "payonce";
import { friendbotAccount } from "../chaos/accounts.mjs";
import { paymentsOnHorizon, twoLedgersLater } from "./pay-twice.mjs";

const SERVER = fileURLToPath(new URL("../packages/payonce-mcp/dist/main.js", import.meta.url));
const RPC_URL = "https://soroban-testnet.stellar.org";
const HORIZON_URL = "https://horizon-testnet.stellar.org";
const CALL = "invoice-17";

/** The whole example. The tests give it a pretend ledger. Returns how many payments Horizon shows. */
export async function example({ rpc, rpcUrl, horizonUrl, friendbotUrl, serverArgs = [SERVER], pauseMs = 1000, say }) {
  const [keypair, recipient] = await Promise.all([friendbotAccount(friendbotUrl), friendbotAccount(friendbotUrl)]);
  const [payer, to] = [keypair.publicKey(), recipient.publicKey()];
  const ledger = () => rpc.latestLedger();
  await twoLedgersLater({ now: ledger, seen: ledger }, pauseMs);
  say(`New payer:     ${payer}`);
  say(`New recipient: ${to}`);

  const folder = mkdtempSync(join(tmpdir(), "payonce-agent-"));
  const client = new Client({ name: "payonce-example", version: "0.0.0" });
  try {
    // The client starts the server, as Claude Desktop or any other MCP client does. The key goes to the server only.
    await client.connect(new StdioClientTransport({
      command: process.execPath, args: serverArgs, stderr: "ignore",
      env: {
        ...(process.env.NODE_OPTIONS && { NODE_OPTIONS: process.env.NODE_OPTIONS }),
        PAYONCE_SECRET: keypair.secret(), PAYONCE_RUN_ID: "example", PAYONCE_SPEND_CAP: '{"native":"5"}', PAYONCE_APPROVAL: "within-cap",
        PAYONCE_STORE: join(folder, "agent.sqlite"), PAYONCE_RPC_URL: rpcUrl, PAYONCE_HORIZON_URL: horizonUrl,
      },
    }));
    say("MCP server started. It may spend 5 XLM at most.");

    const hashes = [];
    for (let time = 1; time <= 3; time++) {
      say(`Call ${time}: payonce_pay, 1 XLM, callId "${CALL}"`);
      const reply = await client.callTool({ name: "payonce_pay", arguments: { to, amount: "1", callId: CALL } }, { timeout: 600_000 });
      const text = reply.content.map((c) => c.text ?? "").join("\n");
      if (reply.isError) throw new Error(text);
      const { state, transaction } = JSON.parse(text);
      if (state !== "CONFIRMED") throw new Error(`the payment is ${state}`);
      say(`   ${state}, transaction ${transaction.slice(0, 8)}…${hashes.includes(transaction) ? " (the same one)" : ""}`);
      hashes.push(transaction);
    }

    const payments = await paymentsOnHorizon({ rpc, horizonUrl, payer, to, pauseMs });
    say(`3 calls. Horizon: ${payments} payment${payments === 1 ? "" : "s"} to the recipient`);
    say(`https://stellar.expert/explorer/testnet/tx/${hashes[0]}`);
    return payments;
  } finally {
    await client.close();
    rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
}

if (import.meta.main) {
  setDefaultAutoSelectFamilyAttemptTimeout(5000); // as in pay-twice.mjs
  console.log("\nAn AI agent's payment on Stellar testnet: one tool call, made three times\n");
  try {
    const payments = await example({ rpc: new RpcClient({ rpcUrl: RPC_URL, networkPassphrase: Networks.TESTNET }), rpcUrl: RPC_URL, horizonUrl: HORIZON_URL, say: (line) => console.log(`${line}\n`) });
    if (payments !== 1) process.exitCode = 1;
  } catch (e) {
    console.error(`Stopped: ${e.message}`);
    process.exitCode = 1;
  }
}
