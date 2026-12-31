import { CopyBox } from "@/components/marks";
import { Tabs } from "@/components/tabs";
import { REPO, snippet } from "@/lib/site";
import { MCP_CONFIG } from "@/lib/snippets";

const INSTALL = `git clone ${REPO}.git\ncd payonce\nnpm install\nnpm run build`;

export const Developers = () => (
  <section className="band mist" aria-labelledby="developers">
    <div className="wrap split flip">
      <div>
        <h2 id="developers">For developers</h2>
        <p>Get it from GitHub. You need Node 24.</p>
        <CopyBox label="Commands to install from GitHub" what="the install commands">{INSTALL}</CopyBox>
        <p><a href="/docs/#quickstart">Read the quickstart</a></p>
      </div>
      <Tabs label="Code examples" tabs={[
        { name: "Library", panel: <><p>One call for each payment. Call it again as often as you like.</p><CopyBox label="Example: pay with the library" what="the library example">{snippet("short")}</CopyBox><p><a href="/docs/#api">See every option</a></p></> },
        { name: "AI agent", panel: <><p>Run <code>npm run build:mcp</code>, then add this to your agent&apos;s MCP settings.</p><CopyBox label="MCP settings" what="the MCP settings">{MCP_CONFIG}</CopyBox><p><a href="/app/agent/">How to connect it</a></p></> },
        { name: "Check account", panel: <><p>Look for payments that were sent twice. It only reads, and needs no key.</p><CopyBox label="Command to check an account" what="the command">{"node packages/payonce/dist/cli.js \\\n  check-account G... --network mainnet"}</CopyBox><p><a href="/app/check/">Check a testnet account in your browser</a></p></> },
      ]} />
    </div>
  </section>
);
