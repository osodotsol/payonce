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

/** The same code with an object on one line spread over several, so that it fits a narrow box. Only spaces and line ends change. */
export function folded(code: string, width = 38): string {
  return code.replace(/^(.* = )\{ (.+) \};$/gm, (_, start: string, inside: string) => {
    const lines: string[] = [];
    for (const item of inside.split(", ")) {
      const last = lines.at(-1);
      if (last && `${last} ${item},`.length <= width) lines[lines.length - 1] = `${last} ${item},`;
      else lines.push(`  ${item},`);
    }
    return `${start}{\n${lines.join("\n")}\n};`;
  });
}

/** The settings above in short: the server's name, its command and the names of its variables. */
export function mcpInShort(): string {
  const [name, { command, args, env }] = Object.entries(JSON.parse(MCP_CONFIG).mcpServers)[0] as [string, { command: string; args: string[]; env: Record<string, string> }];
  const file = args[0]!.split("/").slice(-2).join("/");
  return [`server   ${name}`, `command  ${command} …/${file}`, ...Object.keys(env).map((n, i) => `${i ? "        " : "env     "} ${n}`)].join("\n");
}
