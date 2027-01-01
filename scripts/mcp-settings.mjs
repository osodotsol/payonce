// Settings for an MCP client such as Claude Desktop, with a new throwaway testnet payer from Friendbot. For docs/WALKTHROUGH.md.
// Command: node scripts/mcp-settings.mjs | Set-Clipboard
//
// The settings hold the payer's key, so they go to the output only when that is not a screen. The address is shown.

import { fileURLToPath } from "node:url";
import { friendbotAccount } from "../chaos/accounts.mjs";

/** `root` is the folder of the repo, `run` the name of the agent's run. */
export const settingsFor = ({ secret, run, root }) => ({
  mcpServers: {
    payonce: {
      command: "node",
      args: [`${root}packages/payonce-mcp/dist/main.js`],
      env: { PAYONCE_SECRET: secret, PAYONCE_RUN_ID: run, PAYONCE_SPEND_CAP: '{"native":"5"}', PAYONCE_APPROVAL: "ask", PAYONCE_STORE: `${root}payonce-mcp.sqlite` },
    },
  },
});

if (import.meta.main) {
  if (process.stdout.isTTY) {
    console.error("The settings hold a key, so they are not shown. Send them to your clipboard: node scripts/mcp-settings.mjs | Set-Clipboard");
    process.exit(2);
  }
  const payer = await friendbotAccount();
  const root = fileURLToPath(new URL("../", import.meta.url)).replaceAll("\\", "/");
  console.log(JSON.stringify(settingsFor({ secret: payer.secret(), run: `desktop-${new Date().toISOString().slice(0, 10)}`, root }), null, 2));
  console.error(`The settings are ready to paste. Testnet payer: ${payer.publicKey()}`);
}
