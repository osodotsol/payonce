import type { Metadata } from "next";
import { KillTimeline } from "@/components/kill-timeline";
import { Recorded } from "@/components/lab";
import { Badge } from "@/components/marks";
import { replayOf } from "@/lib/lab/replay";
import { accountUrl, kill, latest, number, raw, when } from "@/lib/site";

export const metadata: Metadata = { title: "Replay a crash" };

export default function ReplayPage() {
  const batch = replayOf(latest, "S4");
  return (
    <>
      <h1>Replay a crash</h1>
      <p className="lead">Our payout console was killed in the middle of a list, then started again. It finished the list and paid nobody twice.</p>
      <p><Badge /> Testnet run of {when(kill.startedAt)}, {kill.mode} mode.</p>
      <ol className="replay">
        <li><p className="figure">{number(kill.before.expected)}</p><h2 className="tiletitle">Saved</h2><p className="small">Every payment is written down before any is sent.</p></li>
        <li><p className="figure">{number(kill.before.paidOnce)}</p><h2 className="tiletitle">Killed</h2><p className="small">The process is stopped with {kill.signal}. {number(kill.before.missing)} people are not paid yet.</p></li>
        <li><p className="figure">{number(kill.after.expected - kill.before.paidOnce)}</p><h2 className="tiletitle">Restarted</h2><p className="small">A new process pays the rest. The list was finished {number(kill.secondsToFinish)} s after the kill.</p></li>
        <li className="dark"><p className="figure">{number(kill.after.paidOnce)}</p><h2 className="tiletitle">Counted</h2><p className="small">Horizon shows {number(kill.after.paidOnce)} people paid, each once.</p></li>
      </ol>
      <section className="box" aria-labelledby="details">
        <h2 id="details">Every step</h2>
        <p>Payer: <a className="mono" href={accountUrl(kill.payer)}>{kill.payer.slice(0, 6)}…{kill.payer.slice(-6)}</a>. <a href={raw(kill.file)}>The full record</a>, <a href={raw("PROTOCOL-console.txt")}>pass rules</a>.</p>
        <KillTimeline kill={kill} open />
      </section>
      <section className="box" aria-labelledby="chaos">
        <h2 id="chaos">The same with {number(batch.payonce.expected)} payments</h2>
        <p>In the full chaos run, PayOnce&apos;s process was killed {number(batch.crashes)} times and started again.</p>
        <Recorded replay={batch} />
      </section>
    </>
  );
}
