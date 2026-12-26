import type { Metadata } from "next";
import { ANY_OPEN, TRANSITIONS, type FromSpec } from "payonce";
import { Code, Proof, Scroll } from "@/components/parts";
import { StateDiagram } from "@/components/diagram";
import { feeOf, totals } from "@/lib/evidence";
import { addOns, fact, latest, number, raw, receiptTtl, runUrl, snippet } from "@/lib/site";

export const metadata: Metadata = { title: "Docs" };

const from = (f: FromSpec) => (f === null ? "(none)" : f === ANY_OPEN ? "any open state" : f);

export default function Docs() {
  const ttl = receiptTtl();
  const limit = totals(latest.data).unprotected;
  const fee = (sender: "classic" | "receipt") => number(feeOf(latest.data, sender).highest);
  return (
    <div className="wrap docs">
      <nav aria-label="On this page" className="toc">
        <ul>
          <li><a href="#quickstart">Quickstart</a></li><li><a href="#modes">Which mode</a></li><li><a href="#api">API</a></li>
          <li><a href="#agents">AI agents</a></li><li><a href="#states">States</a></li><li><a href="#limits">Limits</a></li>
        </ul>
      </nav>
      <div>
        <h1>Docs</h1>
        <p className="lead">PayOnce keeps a record of each payment and asks the ledger, not the reply, whether it was paid.</p>

        <section aria-labelledby="quickstart">
          <h2 id="quickstart">Quickstart</h2>
          <p>You need Node 24. PayOnce is not on npm yet, so work inside the repo for now.</p>
          <ol>
            <li><h3>Build it</h3><Code label="Build commands">{"npm install\nnpm run build"}</Code></li>
            <li><h3>Pay</h3><p>Replace your own build, sign, send and retry code with this. The <code>key</code> is your own ID for the payment, for example <code>payroll-2026-12:emp-23</code>.</p><Code label="Example code for one payment">{snippet("after")}</Code></li>
            <li><h3>Finish what a crash left open</h3><p>Call <code>resume()</code> when your app starts, as above. It drives every open payment to an end.</p></li>
            <li><h3>Read the result</h3><p><code>result.state</code> is <code>CONFIRMED</code>, with the hash in <code>result.evidence.txHash</code>, or <code>NEEDS_ATTENTION</code>, with the cause in <code>result.reason</code>.</p></li>
            <li><h3>If more than one server pays: receipt mode</h3><p>Put the receipt contract on testnet, then create PayOnce with <code>mode: &quot;receipt&quot;</code> and <code>receiptContract</code>. The command reads your testnet key from <code>PAYONCE_SECRET</code>.</p><Code label="Command to deploy the receipt contract">{"node packages/payonce/dist/cli.js deploy-receipt --network testnet"}</Code></li>
          </ol>
          <p>A complete small app that does all this is in the repo, in <code>apps/console</code>.</p>
        </section>

        <section aria-labelledby="modes">
          <h2 id="modes">Which mode</h2>
          <Scroll label="Classic and receipt mode compared">
            <table>
              <thead><tr><th scope="col">&nbsp;</th><th scope="col">Classic</th><th scope="col">Receipt</th></tr></thead>
              <tbody>
                <tr><th scope="row">Use it when</th><td>One machine pays. Several processes are fine if they share one SQLite file</td><td>Two or more servers may pay the same list, each with its own store</td></tr>
                <tr><th scope="row">What stops the second payment</th><td>The record in your store</td><td>The contract on the ledger, and your store</td></tr>
                <tr><th scope="row">Two servers with separate stores</th><td><strong>Can pay twice.</strong> In our run, {number(limit.more)} of {number(limit.payments)} people were paid more than once (<a href={runUrl(latest.id, "S5c")}>S5c</a>)</td><td>One payment lands and the other is refused</td></tr>
                <tr><th scope="row">Network fee in our run, in stroops</th><td>{fee("classic")}</td><td>{fee("receipt")}</td></tr>
                <tr><th scope="row">Proof on the ledger</th><td>An ordinary payment</td><td>A payment and a receipt: token, recipient, amount, ledger</td></tr>
              </tbody>
            </table>
          </Scroll>
          <p>Not sure? If a second server could ever run the same job, choose receipt mode. Do not change the mode of payments that are still open: <code>resume()</code> refuses to carry them over.</p>
        </section>

        <section aria-labelledby="api">
          <h2 id="api">API</h2>
          <p><code>createPayOnce(options)</code> returns an object with four functions.</p>
          <Scroll label="Functions">
            <table>
              <thead><tr><th scope="col">Function</th><th scope="col">What it does</th></tr></thead>
              <tbody>
                <tr><th scope="row"><code>pay(payment)</code></th><td>Pays once and waits for the end. For a key that is already stored it sends nothing and returns the stored result</td></tr>
                <tr><th scope="row"><code>payBatch(payments, {"{ concurrency }"})</code></th><td>Saves the whole list first, then pays it. Gives one entry for each payment, with a <code>result</code> or an <code>error</code>. The option <code>onItem(item, index)</code> is called as each one is done, for showing progress</td></tr>
                <tr><th scope="row"><code>resume()</code></th><td>Drives every open payment to an end. Call it at startup</td></tr>
                <tr><th scope="row"><code>status(key)</code></th><td>The stored result with the address, asset, amount and transaction hash, or <code>null</code>. It asks no server</td></tr>
              </tbody>
            </table>
          </Scroll>
          <p>A payment is <code>{"{ key, to, asset, amount }"}</code>. <code>asset</code> is <code>&quot;native&quot;</code> or <code>&quot;CODE:ISSUER&quot;</code>. <code>amount</code> is a decimal string such as <code>&quot;25.00&quot;</code>.</p>
          <Scroll label="Options">
            <table>
              <thead><tr><th scope="col">Option</th><th scope="col">Meaning</th></tr></thead>
              <tbody>
                <tr><th scope="row"><code>rpc</code></th><td>The connection, usually <code>new RpcClient({"{ rpcUrl, networkPassphrase, receiptContract }"})</code></td></tr>
                <tr><th scope="row"><code>networkPassphrase</code></th><td>The network. It is part of every key, so a testnet record never stands for a mainnet payment</td></tr>
                <tr><th scope="row"><code>store</code></th><td><code>new SqliteStore(file)</code>. <code>MemoryStore</code> is for tests: it forgets everything in a crash</td></tr>
                <tr><th scope="row"><code>signer</code></th><td>Your public key and a function that signs. PayOnce never sees the secret key</td></tr>
                <tr><th scope="row"><code>mode</code>, <code>receiptContract</code></th><td><code>&quot;classic&quot;</code>, or <code>&quot;receipt&quot;</code> with the contract&apos;s address</td></tr>
                <tr><th scope="row"><code>namespace</code></th><td>Keeps the keys of two apps with the same payer apart</td></tr>
                <tr><th scope="row"><code>lockTtlMs</code></th><td>How long the payments of a crashed process stay locked before another one may go on with them</td></tr>
                <tr><th scope="row"><code>allowMainnet</code>, <code>spendCap</code></th><td>Mainnet is refused unless both are set. Nothing here has run on mainnet</td></tr>
              </tbody>
            </table>
          </Scroll>
          <p>Errors to expect: <code>KeyConflict</code> (this key was used with another recipient, asset or amount; nothing was sent), <code>InvalidPayment</code>, <code>SpendCapExceeded</code> and <code>RpcUnavailable</code> (the payment stays open; call <code>resume()</code> later).</p>
        </section>

        <section aria-labelledby="agents">
          <h2 id="agents">Payments by an AI agent</h2>
          <p>Agent frameworks repeat a tool call when a reply is lost. <code>payonce/agent</code> makes the payment ID from the run and the tool call, so a repeated call pays once.</p>
          <Code label="Code of a payment tool for an agent">{`import { createAgentPayments } from "payonce/agent";

const agent = createAgentPayments({
  payonce, store,
  spendCapPerRun: { native: "20" },
  approve: (payment) => askAPerson(payment), // only true lets it through
});
await agent.pay({ runId, toolCallId, to, asset: "native", amount: "2.50" });`}</Code>
          <p>It cannot tell when a model decides to pay a second time: that is a new call, and so a new payment. The cap for each run and the approval are for that. Take <code>runId</code> and <code>toolCallId</code> from your framework, never from the model&apos;s own text. One recorded testnet run uses it, through our MCP server: <Proof of={addOns.mcp} />. The rest of its tests run on the pretend ledger.</p>
        </section>

        <section aria-labelledby="states">
          <h2 id="states">States</h2>
          <p>A payment is saved before it is signed, and signed before it is sent. After that only a lookup by transaction hash, or a receipt, moves it on. The reply to a send never does.</p>
          <StateDiagram />
          <p>While a transaction can still land, PayOnce sends the same signed bytes again. A new one is built only after the old one is proven dead: its last valid ledger has passed, and it is still not found one ledger later.</p>
          <Scroll label="Every allowed step">
            <table>
              <caption>Every allowed step, read from the library when this page is built.</caption>
              <thead><tr><th scope="col">From</th><th scope="col">Because</th><th scope="col">To</th></tr></thead>
              <tbody>{TRANSITIONS.map((t) => <tr key={`${t.from}${t.event}`}><td><code>{from(t.from)}</code></td><td>{t.ref}</td><td><code>{t.to}</code></td></tr>)}</tbody>
            </table>
          </Scroll>
          <p>R1 to R8 are the rules and F01 to F14 the failure cases in <code>docs/PLAN.md</code>.</p>
        </section>

        <section aria-labelledby="limits">
          <h2 id="limits">Limits</h2>
          <ul className="plain">
            <li><strong>Two servers with separate stores in classic mode (S5c).</strong> Not protected. In our run {number(limit.more)} of {number(limit.payments)} people were <a href={runUrl(latest.id, "S5c")}>paid more than once</a>. Use receipt mode or one shared store.</li>
            <li><strong>Receipts expire.</strong> The contract keeps a receipt for {number(ttl.ledgers)} ledgers, about {number(ttl.days)} days. PayOnce does not extend it, and we have not tested what happens later. Do not count on a receipt to stop a retry that comes after that.</li>
            <li><strong>A blocked duplicate costs a fee.</strong> When two servers race and the contract refuses one, that transaction still pays the network. We measured {number(fact.blocked.fee)} stroops (<a href={raw(fact.blocked.file)}>record</a>). It moves no money.</li>
            <li><strong>RPC servers forget.</strong> They keep transactions for about 7 days. An older open payment is settled from its receipt, or ends as <code>NEEDS_ATTENTION</code>.</li>
            <li><strong>One payment at a time for each payer.</strong> Stellar takes an account&apos;s transactions in order. More speed needs more paying accounts.</li>
            <li><strong>Testnet only.</strong> The mainnet guard has been tested offline only.</li>
          </ul>
        </section>
      </div>
    </div>
  );
}
