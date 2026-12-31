// The logos are files of our own, taken unchanged from Simple Icons. Owners and licences: docs/CREDITS.md.

const TOOLS = [["Stellar", "stellar"], ["Soroban", "stellar"], ["Horizon", "stellar"], ["Rust", "rust"], ["TypeScript", "typescript"], ["Node.js", "nodedotjs"], ["MCP", "modelcontextprotocol"], ["SQLite", "sqlite"]] as const;

const Row = ({ copy = false }: { copy?: boolean }) => (
  <ul aria-hidden={copy || undefined}>{TOOLS.map(([name, logo]) => <li key={name}><img src={`/logos/${logo}.svg`} width="24" height="24" alt="" />{name}</li>)}</ul>
);

/** The second row is a copy, so that the band has no end. */
export const BuiltWith = () => (
  <section className="built" aria-labelledby="built">
    <div className="wrap"><h2 id="built">Built with</h2><div className="belt"><div><Row /><Row copy /></div></div></div>
  </section>
);
