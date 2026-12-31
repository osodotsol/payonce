import type { Metadata } from "next";
import { KillTimeline } from "@/components/kill-timeline";
import { Recorded } from "@/components/lab";
import { Badge } from "@/components/marks";
import { kill, number, recordedCrashes } from "@/lib/site";

export const metadata: Metadata = { title: "Replay a crash" };

export default function ReplayPage() {
  return (
    <>
      <h1>Replay a crash</h1>
      <p className="lead">A payout app was stopped in the middle of its list, then started again. It finished the list and paid nobody twice.</p>
      <p><Badge /> A real run on Stellar testnet.</p>
      <ol className="replay">
        <li><p className="figure">{number(kill.before.expected)}</p><h2 className="tiletitle">Saved</h2><p className="small">Every payment is written down before any is sent.</p></li>
        <li><p className="figure">{number(kill.before.paidOnce)}</p><h2 className="tiletitle">Stopped</h2><p className="small">The app is killed. {number(kill.before.missing)} people are not paid yet.</p></li>
        <li><p className="figure">{number(kill.after.expected - kill.before.paidOnce)}</p><h2 className="tiletitle">Restarted</h2><p className="small">The app starts again and pays the rest. The list was finished {number(kill.secondsToFinish)} seconds after the crash.</p></li>
        <li className="dark"><p className="figure">{number(kill.after.paidOnce)}</p><h2 className="tiletitle">Paid</h2><p className="small">Stellar shows {number(kill.after.paidOnce)} people paid, each once.</p></li>
      </ol>
      <section className="box" aria-labelledby="details">
        <h2 id="details">Every step</h2>
        <KillTimeline kill={kill} open />
      </section>
      <section className="box" aria-labelledby="longer">
        <h2 id="longer">A longer list, {number(recordedCrashes.payonce.expected)} people</h2>
        <p>This time both apps were stopped and started again while they paid. The one with PayOnce was stopped {number(recordedCrashes.crashes)} times.</p>
        <Recorded replay={recordedCrashes} />
      </section>
    </>
  );
}
