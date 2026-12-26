# PayOnce MCP server

Tools for an AI agent that pays on Stellar **testnet**: if a tool call is repeated, it pays once. A thin layer on
[`payonce/agent`](../payonce/src/agent.ts), with the official MCP TypeScript SDK.

**Status: experimental.** Tested offline. It has no recorded live testnet run yet; the pass rules for that run are in
[evidence/PROTOCOL-mcp.txt](../../evidence/PROTOCOL-mcp.txt).

**Not on npm.** The npm package called `payonce-mcp` belongs to another project. Do not install it for this.

| Tool | What it does |
| --- | --- |
| `payonce_pay` | Pays once for each call ID. Needs an approval, and stays below the cap of the run |
| `payonce_status` | What is known about the payment of a call ID. Sends nothing |
| `payonce_check_account` | Possible duplicates in an account's past payments, on testnet or mainnet. Reads only |

## Start it

From the root of the repo: `npm run build:mcp`. Then let the agent's host start
`node packages/payonce-mcp/dist/main.js` with these variables. There are no arguments.

| Variable | Meaning |
| --- | --- |
| `PAYONCE_SECRET` | Secret key of a testnet account. Read from here only, never logged or returned |
| `PAYONCE_RUN_ID` | ID of the agent's run. Keep it when the server is started again for the same run |
| `PAYONCE_SPEND_CAP` | The most this run may spend, for example `{"native":"5"}`. Assets not listed are refused |
| `PAYONCE_APPROVAL` | `ask` (default): the person at the client approves each new payment. `within-cap`: no question below the cap |
| `PAYONCE_STORE` | The SQLite file, default `payonce-mcp.sqlite`. Keep it: the cap and the payments are in it |
| `PAYONCE_RECEIPT_CONTRACT` | A receipt contract (`C...`): use receipt mode |

## Which repeats it recognises

The payment's name is made from the run ID and the tool call ID. The host should send the ID of the model's tool call as
`_meta["payonce/toolCallId"]`, the same one when it repeats the call. Without it, the model gives `callId` itself. A call
with neither is refused.

- **Same ID:** paid once, also after a crash or a restart, as long as the store and the run ID stay the same.
- **New ID:** a new payment, even with the same recipient and amount. If a model decides to pay again, only the cap and
  the approval stand in its way.
- **If the client cannot ask a person** and `PAYONCE_APPROVAL` is `ask`, nothing is sent.

Mainnet payments are refused.
