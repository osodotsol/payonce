import { Badge, Columns, ColumnsKey } from "@/components/marks";
import { Code, Proof, Scroll, TxLink } from "@/components/parts";
import { feeOf, recipientRows, scenarioRows, totals } from "@/lib/evidence";
import { addOns, fact, labRun, latest, number, raw, receiptTtl, reports, snippet, when } from "@/lib/site";

const plural = (n: number, one: string, many: string) => `${number(n)} ${n === 1 ? one : many}`;

export default function Home() {
  const sum = totals(latest.data);
  const page = `/explorer/${latest.id}/`;
  const race = latest.data.scenarios.find((s) => s.id === "S5b")!;
  const people = recipientRows(race);
  const naive = scenarioRows(race).find((r) => r.sender === "naive")!;
  const timesPaid = (sender: "naive" | "receipt") => people.map((p) => p.paid[sender]?.length ?? 0);
  const tallest = Math.max(...timesPaid("naive"), ...timesPaid("receipt"));
  const again = fact.resend.statuses.filter((s) => s === "TRY_AGAIN_LATER").length;
  const classicFee = feeOf(latest.data, "classic");
  const receiptFee = feeOf(latest.data, "receipt");
  const ttl = receiptTtl();
  const range = (f: { lowest: number; highest: number }) => (f.lowest === f.highest ? number(f.lowest) : `${number(f.lowest)} to ${number(f.highest)}`);

  return (
    <>
      <section className="hero">
        <div className="pitch">
          <h1>Retry anything.<br />Pay once.</h1>
          <div>
            <p className="lead">A reply gets lost, your app retries, and someone is paid twice. Or it crashes, and someone is never paid. PayOnce is for payout apps and AI agents that send money on Stellar.</p>
            <p>It is a TypeScript library with a small Soroban contract. Each payment your app sends lands once, through timeouts, crashes and restarts, and, in receipt mode, with two servers retrying at the same time.</p>
            <div className="actions"><a className="button primary" href="/lab/">Try the live Lab</a><a className="button" href="/explorer/">See the evidence</a></div>
          </div>
        </div>
        <div className="compare">
          <h2>The same {number(people.length)} people, paid by two servers that do not know of each other</h2>
          {(["naive", "receipt"] as const).map((sender) => {
            const times = timesPaid(sender);
            const more = times.filter((n) => n > 1).length;
            const name = sender === "naive" ? "Naive sender" : "PayOnce, receipt mode";
            return (
              <figure key={sender}>
                <figcaption><span className={more ? "count wrong" : "count"}>{number(more)} <small>of {number(times.length)}</small></span><span>paid more than once</span><br /><strong>{name}</strong></figcaption>
                <Columns who={name} times={times} tallest={tallest} />
              </figure>
            );
          })}
          <p><Badge /> <ColumnsKey /></p>
          <p>One column is one person. Its height is how many times the public ledger shows them being paid. This is scenario S5b of our testnet run of {when(latest.data.startedAt)}. <a href={`${page}S5b/`}>Open every transaction</a>. The naive count changes from run to run, because it depends on timing; here it was {number(naive.more)}. The naive sender is our own example, not any project&apos;s code.</p>
        </div>
      </section>

      <section aria-labelledby="failure">
        <h2 id="failure">The failure it fixes</h2>
        <p><strong>23 December 2026, Stellar testnet.</strong> We sent one signed payment {number(fact.resend.statuses.length)} times, as an app does when it gets no answer. It was paid once. But {again === 2 ? "the last two" : number(again)} replies were <code>TRY_AGAIN_LATER</code>, which reads like &ldquo;not sent yet&rdquo;. If an app believes that reply, it builds a new transaction and pays the person twice.</p>
        <p>The payment: <TxLink hash={fact.resend.hash} />. <a href={raw(fact.resend.file)}>Our record of that day</a>.</p>
        <div className="pair">
          <div><h3>Before: a retry that can pay twice</h3><Code label="Code of a retry that can pay twice">{snippet("before")}</Code><p>This is the pattern described in <a href="https://github.com/Neurowealth/Backend/issues/657">a public issue</a> on our list of related projects. The code is ours, not theirs. Our tests run it: when the confirmation comes late, it pays twice.</p></div>
          <div><h3>After: the same payment with PayOnce</h3><Code label="Code of the same payment with PayOnce">{snippet("after")}</Code><p>This is the file our tests run, under the same late confirmation. They ask for the payment four times, with a restart in between. The person is paid once.</p></div>
        </div>
      </section>

      <section aria-labelledby="run">
        <h2 id="run">Run it</h2>
        <p>You need Node 24. No account and no key. The demo makes throwaway testnet accounts and pays the same people with a naive sender and with PayOnce. PayOnce is not on npm yet, so run this in the repo. To use it in your own app, read the <a href="/docs/">quickstart</a>.</p>
        {/* TODO(M5): git clone line with the public repo URL */}
        <Code label="Commands to run the demo">{"npm install\nnpm run demo"}</Code>
      </section>

      <section aria-labelledby="receipts">
        <h2 id="receipts">Receipts</h2>
        <Scroll label="Results and the files they come from">
          <table>
            <caption>Each figure is read from the file beside it when this site is built.</caption>
            <thead><tr><th scope="col">Result</th><th scope="col">What it means</th><th scope="col">File</th></tr></thead>
            <tbody>
              <tr><th scope="row">{number(sum.payonce.more)} of {number(sum.payonce.payments)}</th><td>Payments that PayOnce made more than once in the full chaos run ({sum.payonce.scenarios.join(", ")}); {number(sum.payonce.missing)} were missing. <strong>Not in this count:</strong> in S5c, a setup PayOnce does not protect, {number(sum.unprotected.more)} of {number(sum.unprotected.payments)} were paid more than once.</td><td><a href={page}>Full run</a></td></tr>
              <tr><th scope="row">{number(sum.naive.more)} of {number(sum.naive.payments)}</th><td>Payments that the naive sender made more than once in the same run, S5c included; {plural(sum.naive.missing, "was", "were")} missing</td><td><a href={page}>Full run</a></td></tr>
              <tr><th scope="row">{number(fact.crash.once)} of {number(fact.crash.payments)}</th><td>Payments made exactly once although the process was killed in the middle</td><td><a href={raw(fact.crash.file)}>Crash recovery</a></td></tr>
              <tr><th scope="row">{number(fact.faults.once)} of {number(fact.faults.payments)}</th><td>Payments made exactly once through lost replies, 503 errors and false replies</td><td><a href={raw(fact.faults.file)}>Proxy faults</a></td></tr>
              {labRun && <tr><th scope="row">{number(labRun.payonce.once)} of {number(labRun.payonce.expected)}</th><td>People whom PayOnce paid exactly once in a recorded run of the <a href="/lab/">hosted Lab</a>, {when(labRun.date)}. The naive sender paid {number(labRun.naive.more)} of {number(labRun.naive.expected)} more than once</td><td><a href={raw(labRun.file)}>Hosted Lab</a></td></tr>}
              <tr><th scope="row">{range(classicFee)} / {range(receiptFee)}</th><td>Network fee of one payment in stroops, classic mode / receipt mode</td><td><a href={page}>Full run</a></td></tr>
              <tr><th scope="row">{number(fact.blocked.fee)}</th><td>Fee in stroops for a duplicate that the contract blocked. It moved no money</td><td><a href={raw(fact.blocked.file)}>Race</a></td></tr>
            </tbody>
          </table>
        </Scroll>
        <p>All {number(reports.length)} recorded runs, with every hash: <a href="/explorer/">Evidence</a>.</p>
      </section>

      <section aria-labelledby="addons">
        <h2 id="addons">Add-ons</h2>
        <div className="pair">
          <div><h3>Check your account</h3><p>Lists possible duplicates among the payments an account has already sent, with the reason and every transaction. It reads the public ledger and needs no key. It cannot know what was intended. <a href="/explorer/check/">Check any testnet account</a>.</p><p><Proof of={addOns.checkAccount} /></p></div>
          <div><h3>MCP server for AI agents</h3><p>An agent repeats a tool call, and the payment is still made once. With a spending cap for each run and an approval, on testnet only. If a model decides to pay again under a new ID, that is a new payment; the cap and the approval are for that.</p><p><Proof of={addOns.mcp} /></p></div>
        </div>
      </section>

      <section aria-labelledby="limits">
        <h2 id="limits">What it does not do</h2>
        <ul className="plain">
          <li><strong>Classic mode protects one machine.</strong> Two servers with separate stores can pay twice in classic mode. We tested it: {number(sum.unprotected.more)} of {number(sum.unprotected.payments)} people were <a href={`${page}S5c/`}>paid more than once</a>. Use receipt mode there.</li>
          <li><strong>Receipt mode costs more and is slower.</strong> The fee is in the table above, and the seconds are in <a href={page}>the run</a>.</li>
          <li><strong>A blocked duplicate still costs a fee.</strong></li>
          <li><strong>Receipts do not live for ever.</strong> The contract keeps one for about {number(ttl.days)} days of ledgers.</li>
          <li><strong>Testnet only so far.</strong> One seed, and {number(race.runs[0]!.payments)} payments for each sender in each scenario. Nothing here has run on mainnet.</li>
        </ul>
        <p><a href="/docs/#limits">All limits, in detail</a></p>
      </section>
    </>
  );
}
