import type { Metadata } from "next";
import { Lab } from "@/components/lab";
import { replayOf } from "@/lib/lab/replay";
import { labRun, number, raw, reports, when } from "@/lib/site";

export const metadata: Metadata = { title: "Watch it live" };

export default function LivePage() {
  const demo = reports.find((r) => r.kind === "demo")!;
  return (
    <>
      <h1>Watch it live</h1>
      <p className="lead">Two senders pay the same five accounts on Stellar testnet, while their replies get lost. One is a deliberately naive example. The other is PayOnce. Then the public ledger is counted.</p>
      <Lab replay={replayOf(demo, "S1")} />
      <section className="box" aria-labelledby="about">
        <h2 id="about">What is live and what is recorded</h2>
        <ul className="plain">
          <li><strong>Live</strong> means new transactions on testnet, made when you press the button. Test XLM has no value. Open any hash to check it.</li>
          <li><strong>Recorded</strong> means one of our earlier testnet runs, read from <code>evidence/</code> when this site was built. If a limit is reached, or another visitor&apos;s run is going, you see one of those.</li>
          <li>The naive sender is our own example, not any project&apos;s code. It believes that no reply means &ldquo;not sent&rdquo;.</li>
          <li><strong>The naive sender may pay nobody twice on some runs.</strong> It depends on which replies are lost, and when. PayOnce must always show 0 paid more than once; anything else would be a bug.</li>
          <li>A live run cannot show a crash and a restart: it is one request to a server that forgets everything afterwards. That is recorded instead: <a href="/app/replay/">Replay a crash</a>.</li>
          <li>Your live run is a demonstration, not part of our evidence. The numbers on the other pages come from the recorded runs.{labRun && <> One run of this page was recorded, on {when(labRun.date)}: PayOnce paid {number(labRun.payonce.once)} of {number(labRun.payonce.expected)} exactly once, and the naive sender paid {number(labRun.naive.more)} of {number(labRun.naive.expected)} more than once (<a href={raw(labRun.file)}>file</a>).</>}</li>
        </ul>
      </section>
    </>
  );
}
