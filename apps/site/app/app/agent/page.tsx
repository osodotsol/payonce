import type { Metadata } from "next";
import { CopyBox } from "@/components/marks";
import { Code, Proof } from "@/components/parts";
import { addOns, raw } from "@/lib/site";
import { MCP_CONFIG } from "@/lib/snippets";

export const metadata: Metadata = { title: "Connect an agent" };

export default function AgentPage() {
  return (
    <>
      <h1>Connect an agent</h1>
      <p className="lead">An agent repeats a tool call, and the payment still lands once. This MCP server gives it three tools: pay, look up a payment, and check an account.</p>
      <p><Proof of={addOns.mcp} />, with an MCP client · <a href={raw("PROTOCOL-mcp.txt")}>pass rules</a></p>
      <section className="box" aria-labelledby="connect">
        <h2 id="connect">Add it to your agent&apos;s host</h2>
        <p>Build it in the repo first. It is not on npm; the npm package called <code>payonce-mcp</code> belongs to another project.</p>
        <Code label="Command to build the MCP server">npm run build:mcp</Code>
        <p>Then add this to the host&apos;s MCP settings, with the path to your copy of the repo:</p>
        <CopyBox label="MCP settings" what="the MCP settings">{MCP_CONFIG}</CopyBox>
        <p className="small"><code>PAYONCE_SECRET</code> is the key of a testnet account of yours. Many hosts read it from your environment when it is written like this; for others, set it in the host&apos;s own settings file. This site never asks for it.</p>
      </section>
      <section className="box" aria-labelledby="guards">
        <h2 id="guards">What holds the agent back</h2>
        <dl className="about">
          <div><dt>Same call ID</dt><dd>One payment, also after a crash or a restart, as long as the store and the run ID stay the same.</dd></div>
          <div><dt>Spend cap</dt><dd><code>PAYONCE_SPEND_CAP</code> is the most one run may spend. Assets that are not listed are refused.</dd></div>
          <div><dt>Approval</dt><dd><code>PAYONCE_APPROVAL</code> is <code>ask</code> unless you change it: a person approves each new payment. If nobody can be asked, nothing is sent.</dd></div>
          <div><dt>Network</dt><dd>Testnet. Mainnet payments are refused.</dd></div>
        </dl>
        <p className="small" style={{ marginTop: "1rem" }}>If a model decides to pay again under a new call ID, that is a new payment. The cap and the approval are for that.</p>
      </section>
    </>
  );
}
