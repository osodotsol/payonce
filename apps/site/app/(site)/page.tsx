import { BigNumber } from "@/components/big-number";
import { CheckAccount } from "@/components/check-account";
import { HeroPhoto } from "@/components/hero-photo";
import { Chips } from "@/components/chips";
import { KillInShort } from "@/components/kill-timeline";
import { Badge, CopyBox } from "@/components/marks";
import { Code, Tested } from "@/components/parts";
import { Streaks } from "@/components/streaks";
import { Receipt, Recheck } from "@/components/verify-parts";
import { feeOf, totals } from "@/lib/evidence";
import { addOns, dayOf, example, fact, kill, latest, live, market, number, raw, receiptTtl, runUrl, snippet, when, TESTS } from "@/lib/site";
import { MCP_CONFIG, folded, mcpInShort } from "@/lib/snippets";

const BUILT_WITH = ["Stellar", "Soroban", "Horizon", "Rust", "TypeScript", "MCP", "Node.js", "SQLite", "Vitest", "GitHub Actions"];

const FAILURES = [
  ["A lost reply", "paid twice", "The payment landed. Your app never heard, so it sends a new one."],
  ["A crash", "never paid", "The app stops in the middle of a list. Nobody knows who is left."],
  ["Two servers", "both pay", "Each one thinks that the job is its own."],
] as const;

const REFUSED = [
  ["TRY_AGAIN_LATER", "A misleading reply.", "PayOnce resends the same signed payment, not a new one.", "the state machine: only the ledger moves a payment on"],
  ["AlreadyPaid", "Two servers race.", "The contract refuses the second.", "the receipt contract"],
  ["txTooLate", "An expired payment", "is proven dead before a new one is built.", "the ledger limit in the transaction, and a second look one ledger later"],
  ["KeyConflict", "Same ID, different amount.", "Nothing is sent.", "the unique payment key in the store"],
] as const;

export default function Home() {
  const { payonce, unprotected } = totals(latest.data);
  const { found, entries } = market();
  const passed = live.filter((r) => r.result === "PASS").length;
  const ttl = receiptTtl();
  const fee = (sender: "classic" | "receipt") => number(feeOf(latest.data, sender).highest);
  const run = runUrl(latest.id);
  const unprotectedRun = runUrl(latest.id, "S5c");
  return (
    <>
      <section className="hero dark" aria-labelledby="hero">
        <HeroPhoto />
        <Streaks />
        <div className="wrap">
          <div className="labels">
            <p className="tag">BUILT ON <b>Stellar</b></p>
            <ul className="uses"><li>For payout apps</li><li>For AI agents</li><li>Check any account</li></ul>
          </div>
          <h1 id="hero">Retries happen.<br />Double payments shouldn&rsquo;t.</h1>
          <p className="lead">PayOnce makes every Stellar payment land exactly once: no double payments, no missing payments, even when replies get lost, apps crash or, in receipt mode, two servers retry at the same time.</p>
          <div className="actions"><a className="button primary" href="/app/live/">Watch it live</a><a className="button" href="#check">Check your account</a></div>
          <div className="proofs">
            <p className="proofline"><a href={run}>{number(payonce.more)} paid twice in {number(payonce.payments)} testnet payments · {number(payonce.missing)} missing · every transaction checkable on Stellar</a></p>
            <p className="small">Full run of {dayOf(latest.data.startedAt)}. Not counted: classic mode with two separate stores, see <a href="#limits">Limits</a>.</p>
            <p className="proofline"><a href="#judges">Judges: 3-minute path →</a></p>
          </div>
        </div>
      </section>

      <section className="band mist" aria-labelledby="ways">
        <div className="wrap">
          <h2 id="ways" className="intro">One engine. Three ways to use it.</h2>
          <div className="three fade">
            <div className="card">
              <h3>Add it to your app</h3>
              <p>Replace your send-and-retry code with one call. Crashes and retries can&apos;t pay twice.</p>
              <CopyBox label="Example: one call that pays once" what="the example">{folded(snippet("short"))}</CopyBox>
              <p className="cardfoot"><Tested of={{ proven: !payonce.more && !payonce.missing, file: latest.id, date: latest.data.startedAt }} href={run} /> <a href="/docs/#quickstart">Quickstart</a></p>
            </div>
            <div className="card">
              <h3>Give it to your AI agent</h3>
              <p>An agent repeats a tool call, and the payment still lands once. A spend cap and approval are built in.</p>
              <CopyBox label="MCP settings, in short" what="the full MCP settings" full={MCP_CONFIG}>{mcpInShort()}</CopyBox>
              <p className="cardfoot"><Tested of={addOns.mcp} /> <a href="/app/agent/">How to connect it</a></p>
            </div>
            <div className="card" id="check">
              <h3>Check your account</h3>
              <p>Paste any Stellar address. See payments that look like the same payment sent twice.</p>
              <CheckAccount example={example} card />
              <p className="cardfoot"><Tested of={addOns.checkAccount} /> <span className="small">No key needed</span></p>
            </div>
          </div>
          <p className="under">Every claim above was tested live on Stellar testnet. <a href="/app/verify/">Verify it yourself →</a></p>
        </div>
      </section>

      <section className="built" aria-labelledby="built">
        <div className="wrap"><h2 id="built">Built with</h2><ul>{BUILT_WITH.map((name) => <li key={name}>{name}</li>)}</ul></div>
      </section>

      <section className="band" aria-labelledby="problem">
        <div className="wrap">
          <h2 id="problem" className="intro">A lost reply looks like a failed payment.</h2>
          <ol className="failures fade">
            {FAILURES.map(([cause, effect, why], i) => <li key={cause}><span className="no" aria-hidden="true">0{i + 1}</span><h3>{cause} <span className="arrow">→</span> {effect}</h3><p>{why}</p></li>)}
          </ol>
          <h3>Stellar teams dealing with this problem</h3>
          <p>{entries.length} public issues and fixes across {new Set(entries.map((e) => e.project)).size} Stellar projects</p>
          <Chips entries={entries} first={5} />
          <p className="small">Public issues and pull requests about unsafe retries, unclear replies or double counting, found on {found}. Some are fixes or requests, and some may be closed by now. None of these projects endorses PayOnce.</p>
        </div>
      </section>

      <section className="band" aria-labelledby="recover" style={{ paddingTop: 0 }}>
        <div className="wrap split">
          <div className="frame fade">
            <h3>Payout of {number(kill.before.expected)} people</h3>
            <p className="small"><Badge /> {when(kill.startedAt)}, Stellar testnet</p>
            <KillInShort kill={kill} />
          </div>
          <div>
            <p className="kicker">Recover</p>
            <h2 id="recover">Kill the payout. It finishes the list, once.</h2>
            <div className="actions"><a className="button primary" href="/app/live/">Watch it live</a><a className="button" href="/app/replay/">See the payments</a></div>
            <ul className="points">
              <li>A crash loses nothing</li>
              <li>A retry resends the same signed payment. A new one is built only after the old one can no longer land.</li>
              <li>The ledger decides, not the reply</li>
            </ul>
          </div>
        </div>
      </section>

      <section className="band" aria-labelledby="verify" style={{ paddingTop: 0 }}>
        <div className="wrap split flip">
          <div>
            <p className="kicker">Verify</p>
            <h2 id="verify">Paid once only when the ledger says so.</h2>
            <Recheck />
          </div>
          <Receipt />
        </div>
      </section>

      <section className="band dark proof" aria-labelledby="refuses">
        <div className="wrap">
          <div>
            <h2 id="refuses">Failures it refuses</h2>
            <p>Each failure below is refused by code, not by luck. <a href={TESTS}>See the tests →</a></p>
          </div>
          <ul className="refusals fade">
            {REFUSED.map(([code, what, then, by]) => <li key={code}><code>{code}</code><p>{what} {then}</p><p className="small">Refused by {by}</p></li>)}
          </ul>
        </div>
      </section>

      <section className="band number" aria-labelledby="number">
        <div className="wrap">
          <h2 id="number">No double payments. No missing payments.</h2>
          <BigNumber figures={[
            { name: "Paid twice", value: payonce.more, says: `PayOnce paid ${number(payonce.more)} of ${number(payonce.payments)} payments twice.` },
            { name: "Missing", value: payonce.missing, says: `${number(payonce.missing)} of ${number(payonce.payments)} payments were missing.` },
            { name: "Live runs passed", value: passed, says: `${number(passed)} of ${number(live.length)} recorded live checks passed.` },
          ]} />
          <p className="small">Read from evidence, re-checked against Horizon.<br />Not in the {number(payonce.payments)}: classic mode with two separate stores, which is not protected.</p>
          <p style={{ marginTop: "2rem" }}><a className="button primary" href="/app/runs/">Open the evidence</a></p>
        </div>
      </section>

      <section className="band mist" aria-labelledby="limits">
        <div className="wrap limits">
          <div>
            <h2 id="limits">Limits</h2>
            <ul className="plain">
              <li><strong>Classic mode with two separate stores is not protected.</strong> In our run {number(unprotected.more)} of {number(unprotected.payments)} people were <a href={unprotectedRun}>paid twice (S5c)</a>. Use receipt mode there.</li>
              <li><strong>Receipt mode is slower and costs more.</strong> {fee("receipt")} stroops for a payment, against {fee("classic")} in classic mode.</li>
              <li><strong>A blocked duplicate costs a fee.</strong> We measured <a href={raw(fact.blocked.file)}>{number(fact.blocked.fee)} stroops</a>.</li>
              <li><strong>Receipts last about {number(ttl.days)} days.</strong></li>
              <li><strong>Testnet only.</strong></li>
            </ul>
            <p><a href="/docs/#limits">All limits</a></p>
          </div>
          <div id="judges">
            <h2>Judges: start here (3 minutes)</h2>
            <ol className="steps">
              <li><a href="/app/live/">Watch it live</a></li>
              <li><a href="/app/verify/">Re-check the full run now</a></li>
              <li><a href="/app/runs/">Open the evidence</a></li>
            </ol>
            <p style={{ marginTop: "1.5rem" }}>Or in the repo, with Node 24 (about 7 minutes):</p>
            <Code label="Commands for the repo">{"npm install\nnpm run demo\nnpm run verify"}</Code>
          </div>
        </div>
      </section>

      <section className="band closing" aria-labelledby="closing">
        <div className="wrap"><h2 id="closing">Retry anything. Pay once.</h2><a className="button primary big" href="/app/">Open the app</a></div>
      </section>
    </>
  );
}
