import { CheckAccount } from "@/components/check-account";
import { HeroPhoto } from "@/components/hero-photo";
import { Chips } from "@/components/chips";
import { KillInShort } from "@/components/kill-timeline";
import { BuiltWith } from "@/components/built-with";
import { Difference } from "@/components/difference";
import { Developers } from "@/components/developers";
import { HeroStory } from "@/components/hero-story";
import { HowSteps } from "@/components/how-steps";
import { Badge } from "@/components/marks";
import { RealPayment } from "@/components/real-payment";
import { Still } from "@/components/still";
import { Streaks } from "@/components/streaks";
import { example, kill, market, number, receipt } from "@/lib/site";

const FAILURES = [
  ["A lost reply", "paid twice", "The payment landed. Your app never heard, so it sends a new one."],
  ["A crash", "never paid", "The app stops in the middle of a list. Nobody knows who is left."],
  ["Two servers", "both pay", "Each one thinks that the job is its own."],
] as const;

const HANDLED = [
  ["A misleading reply", "The network says “try again later”, but the payment is already on its way. PayOnce sends the same signed payment, not a new one."],
  ["Two servers at once", "With receipt mode on, a small contract on Stellar refuses the second payment."],
  ["A payment that expired", "PayOnce makes sure that it can never arrive, and only then makes a new one."],
  ["Same name, different amount", "Your app gets an error, and nothing is sent."],
] as const;

export default function Home() {
  const { entries } = market();
  return (
    <>
      <section className="hero dark" aria-labelledby="hero">
        <HeroPhoto />
        <Streaks />
        <HeroStory />
        <Still />
        <div className="wrap">
          <div className="labels">
            <p className="tag">BUILT ON <b>Stellar</b></p>
            <ul className="uses"><li>For payout apps</li><li>For AI agents</li><li>Check any account</li></ul>
          </div>
          <h1 id="hero">Retries happen.<br />Double payments shouldn&rsquo;t.</h1>
          <p className="lead">PayOnce makes every Stellar payment land exactly once: no double payments, no missing payments, even when replies get lost, apps crash or, in receipt mode, two servers retry at the same time.</p>
          <div className="actions"><a className="button primary" href="/app/live/">Watch it live</a><a className="button" href="#check">Check your account</a></div>
        </div>
      </section>

      <section className="band mist" aria-labelledby="ways">
        <div className="wrap">
          <h2 id="ways" className="intro">One engine. Three ways to use it.</h2>
          <div className="three fade">
            <div className="card">
              <h3>Add it to your app</h3>
              <p>Replace your send-and-retry code with one call. Crashes and retries can&apos;t pay twice.</p>
              <ul className="ticks"><li>Pays one person or a whole list</li><li>Goes on by itself after a restart</li><li>XLM and other Stellar assets</li></ul>
              <p className="cardfoot"><a href="#developers">See the code</a> <a href="/docs/#quickstart">Quickstart</a></p>
            </div>
            <div className="card">
              <h3>Give it to your AI agent</h3>
              <p>An agent repeats a tool call, and the payment still lands once.</p>
              <ul className="ticks"><li>You set the most it may spend</li><li>A person approves each payment, unless you turn that off</li><li>Works over MCP, the standard way to give agents tools</li></ul>
              <p className="cardfoot"><a href="/app/agent/">How to connect it</a></p>
            </div>
            <div className="card" id="check">
              <h3>Check your account</h3>
              <p>Paste a Stellar address. See payments that look like the same payment sent twice.</p>
              <CheckAccount example={example} card />
              <p className="cardfoot"><span className="small">Testnet accounts, no key needed</span> <a href="/app/check/#mainnet">Check a mainnet account</a></p>
            </div>
          </div>
        </div>
      </section>

      <BuiltWith />

      <section className="band" aria-labelledby="problem">
        <div className="wrap">
          <h2 id="problem" className="intro">A lost reply looks like a failed payment.</h2>
          <ol className="failures fade">
            {FAILURES.map(([cause, effect, why], i) => <li key={cause}><span className="no" aria-hidden="true">0{i + 1}</span><h3>{cause} <span className="arrow">→</span> {effect}</h3><p>{why}</p></li>)}
          </ol>
          <h3>Stellar teams dealing with this problem</h3>
          <p>{entries.length} public issues and fixes across {new Set(entries.map((e) => e.project)).size} Stellar projects</p>
          <Chips entries={entries} first={5} />
          <p className="small">Public GitHub issues and pull requests about retries and repeated payments. These projects do not endorse PayOnce.</p>
        </div>
      </section>

      <section className="band mist" aria-labelledby="how">
        <div className="wrap">
          <h2 id="how" className="intro">How PayOnce pays once.</h2>
          <HowSteps />
          <p><a href="/docs/">Read the docs</a></p>
        </div>
      </section>

      <section className="band" aria-labelledby="real" style={{ paddingBottom: 0 }}>
        <div className="wrap split flip">
          <div>
            <h2 id="real">See a real one, read from Stellar just now.</h2>
            <p className="lead">Two servers sent the same payment. Your browser asks Stellar what became of it.</p>
            <p className="small">A test payment on Stellar testnet.</p>
          </div>
          <RealPayment proof={receipt} />
        </div>
      </section>

      <section className="band" aria-labelledby="recover">
        <div className="wrap split">
          <div className="frame fade">
            <h3>Payout of {number(kill.before.expected)} people</h3>
            <p className="small"><Badge /> A real run on Stellar testnet</p>
            <KillInShort kill={kill} />
          </div>
          <div>
            <h2 id="recover">Kill the payout. It finishes the list, once.</h2>
            <div className="actions"><a className="button primary" href="/app/live/">Watch it live</a><a className="button" href="/app/replay/">Replay the crash</a></div>
            <ul className="points">
              <li>The whole list is saved before the first payment</li>
              <li>After a restart, only the people who are left get paid</li>
              <li>Send the same list again, and nobody is paid twice</li>
            </ul>
          </div>
        </div>
      </section>

      <section className="band dark proof" aria-labelledby="handled">
        <div className="wrap">
          <div>
            <h2 id="handled">When something goes wrong</h2>
            <p>Your app makes one call. PayOnce takes care of the rest.</p>
          </div>
          <ul className="refusals fade">
            {HANDLED.map(([what, then]) => <li key={what}><h3>{what}</h3><p>{then}</p></li>)}
          </ul>
        </div>
      </section>

      <Developers />

      <Difference />

      <section className="band closing" aria-labelledby="closing">
        <div className="wrap"><h2 id="closing">Retry anything. Pay once.</h2><a className="button primary big" href="/app/">Open the app</a></div>
      </section>
    </>
  );
}
