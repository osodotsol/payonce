// Live test of the MCP server: one payment for a tool call that is repeated, also after the server was restarted.
// Command: node scripts/live/mcp-agent.mjs
// Proves: An agent host that calls payonce_pay twice with one tool call ID, and once more after the server was closed and started again, makes one payment, counted from Horizon; pass rules in evidence/PROTOCOL-mcp.txt.

import { existsSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { auditPayments, ledgerBefore, main, xlm } from "./lib.mjs";

const SERVER = fileURLToPath(new URL("../../packages/payonce-mcp/dist/main.js", import.meta.url));
const CAP = "0.05";
const CALL_ID_META = "payonce/toolCallId";

export async function scenario(ctx) {
  const { report } = ctx;
  const secret = ctx.keypair.secret();
  const nodeArgs = ctx.serverArgs ?? [SERVER];
  if (!ctx.serverArgs && !existsSync(SERVER)) throw new Error("the MCP server is not built: run npm run build:mcp first");
  const spoken = []; // everything the server said, on both of its outputs
  const answers = [];
  let asked = 0;

  /** Starts the server as a process of its own, as an agent's host does, and connects the official client. */
  async function connect() {
    const transport = new StdioClientTransport({
      command: process.execPath, args: nodeArgs, stderr: "pipe",
      env: {
        PAYONCE_SECRET: secret, PAYONCE_RUN_ID: `mcp-agent:${ctx.runId}`, PAYONCE_SPEND_CAP: JSON.stringify({ native: CAP }),
        PAYONCE_STORE: join(ctx.workDir, "mcp.sqlite"), PAYONCE_RPC_URL: ctx.rpcUrl, PAYONCE_HORIZON_URL: ctx.horizonUrl,
      },
    });
    transport.stderr?.on("data", (chunk) => spoken.push(String(chunk)));
    const client = new Client({ name: "payonce-live-test", version: "0.0.0" }, { capabilities: { elicitation: { form: {} } } });
    client.setRequestHandler("elicitation/create", async () => {
      asked++;
      return { action: "accept", content: { approve: true } };
    });
    await client.connect(transport);
    return client;
  }
  async function call(client, step, name, args, id) {
    const result = await client.callTool({ name, arguments: args, ...(id && { _meta: { [CALL_ID_META]: id } }) }, { timeout: 600_000 });
    const text = result.content.map((c) => c.text ?? "").join("\n");
    spoken.push(JSON.stringify(result));
    let value = null;
    if (!result.isError) value = JSON.parse(text);
    answers.push({ step, tool: name, toolCallId: id ?? null, isError: result.isError === true, answer: value ?? text, askedSoFar: asked });
    return { isError: result.isError === true, value, text };
  }

  const units = 100_000n + BigInt(Math.floor(Math.random() * 9999) + 1); // about 0.01 XLM, an amount of this run's own
  const payment = { to: ctx.payee, amount: xlm(units) };
  const since = new Date(Date.now() - 60_000).toISOString();
  const before = await ledgerBefore(ctx);
  const ID = "call-1";

  let client = await connect();
  let paid;
  try {
    const { tools } = await client.listTools();
    report.check("the server offers its three tools", tools.map((t) => t.name).sort().join() === "payonce_check_account,payonce_pay,payonce_status", tools.map((t) => t.name));
    const first = await call(client, "first call", "payonce_pay", payment, ID);
    const second = await call(client, "same ID again", "payonce_pay", payment, ID);
    // The host lost the connection and does not know how its call ended. It starts the server again and repeats it.
    await client.close();
    client = await connect();
    const third = await call(client, "same ID after a restart of the server", "payonce_pay", payment, ID);
    paid = [first, second, third];
    const hashes = paid.map((r) => r.value?.transaction);
    report.check("R1 all three calls are CONFIRMED with one hash", paid.every((r) => r.value?.state === "CONFIRMED") && Boolean(hashes[0]) && new Set(hashes).size === 1, answers);
    report.check("R3 approval was asked for once, for the first call", asked === 1 && answers[0].askedSoFar === 1, { asked });

    const over = await call(client, "above the cap", "payonce_pay", { ...payment, amount: "0.06" }, "call-2");
    report.check("R4 a payment above the cap is refused without asking anybody", over.isError && /cap/.test(over.text) && asked === 1, { ...over, asked });

    await auditPayments(ctx, before, [{ label: "R2 the agent's payment", units, key: null, txHash: hashes[0] }]);

    const status = await call(client, "status", "payonce_status", { callId: ID });
    report.check("R5 payonce_status gives the same hash", status.value?.transaction === hashes[0] && status.value?.state === "CONFIRMED", status);
    const checked = await call(client, "check the payer", "payonce_check_account", { account: ctx.payer, from: since });
    report.check("R5 payonce_check_account sees the payment and no possible duplicate", checked.value?.complete === true && checked.value.payments >= 1 && checked.value.possibleDuplicates.length === 0, checked);
  } finally {
    await client.close();
    report.observe("answers of the server", answers);
    report.observe("times approval was asked for", asked);
    // By name only: a report must not repeat what it is looking for.
    report.check("R6 the secret key is in no answer and in no log line of the server", spoken.length > 0 && !spoken.join("\n").includes(secret));
  }
}

if (import.meta.main) {
  await main({
    name: "mcp-agent",
    needs: ["PAYER_SECRET", "PAYEE"],
    tests: [],
    scenario,
    help: `
mcp-agent: starts our MCP server, calls payonce_pay twice with one tool call ID, restarts the server and calls once
more. Horizon must show one payment of about 0.01 XLM. Classic mode. No AI model takes part.

Environment:
  PAYER_SECRET   secret key of a funded testnet account. Never printed or written.
  PAYEE          address (G...) of another existing testnet account.

Run from the repo root, after npm run build:mcp:  node scripts/live/mcp-agent.mjs
Writes evidence/live/mcp-agent-<timestamp>.json and ends with PASS or FAIL.
Do not use either account elsewhere while it runs.
`,
  });
}
