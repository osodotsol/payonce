/** The parts of a sample that people read, without the indentation of the function around them. */
export function shownParts(text: string, name: string): string {
  const parts = [...text.matchAll(/^ *\/\/ #region shown\n([\s\S]*?)\n *\/\/ #endregion/gm)].map((m) => {
    const lines = m[1]!.split("\n");
    const indent = Math.min(...lines.filter((l) => l.trim()).map((l) => l.length - l.trimStart().length));
    return lines.map((l) => l.slice(indent)).join("\n");
  });
  if (!parts.length) throw new Error(`snippets/${name}.mjs has no region to show`);
  return parts.join("\n");
}

/** What an agent's host needs to start our MCP server. The names are those of packages/payonce-mcp/src/settings.ts. */
export const MCP_CONFIG = JSON.stringify(
  {
    mcpServers: {
      payonce: {
        command: "node",
        args: ["/path/to/payonce/packages/payonce-mcp/dist/main.js"],
        env: { PAYONCE_SECRET: "${PAYONCE_SECRET}", PAYONCE_RUN_ID: "run-1", PAYONCE_SPEND_CAP: '{"native":"5"}', PAYONCE_APPROVAL: "ask" },
      },
    },
  },
  null,
  2,
);
