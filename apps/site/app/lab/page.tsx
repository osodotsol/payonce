import type { Metadata } from "next";
import { Lab, Recorded } from "@/components/lab";
import { replayOf } from "@/lib/lab/replay";
import { labRun, latest, number, raw, reports, when } from "@/lib/site";

export const metadata: Metadata = { title: "Lab" };

export default function LabPage() {
  const demo = reports.find((r) => r.kind === "demo")!;
  const lost = replayOf(demo, "S1");
  const killed = replayOf(latest, "S4");
  return (
    <>
      <h1>Lab</h1>
      <p className="lead">Two senders pay the same five accounts on Stellar testnet, while their replies get lost. One is a deliberately naive example. The other is PayOnce. Then the public ledger is counted.</p>
      <section aria-labelledby="live">
        <h2 id="live">Watch it live</h2>
        <Lab replay={lost} />
      </section>
      <section aria-labelledby="crash">
        <h2 id="crash">What this page cannot show live</h2>
        <p>A crash and a restart. A live run here is one request to a server that forgets everything afterwards, so there is no file to start again from. We recorded that case instead: PayOnce&apos;s process was killed {killed.crashes} times and started again.</p>
        <Recorded replay={killed} />
      </section>
      <section aria-labelledby="about">
        <h2 id="about">What is live and what is recorded</h2>
        <ul className="plain">
          <li><strong>Live</strong> means new transactions on testnet, made when you press the button. Test XLM has no value. Open any hash to check it.</li>
          <li><strong>Recorded</strong> means one of our earlier testnet runs, read from <code>evidence/</code> when this site was built. If a limit is reached, or another visitor&apos;s run is going, you see one of those.</li>
          <li>The naive sender is our own example, not any project&apos;s code. It believes that no reply means &ldquo;not sent&rdquo;.</li>
          <li><strong>The naive sender may pay nobody twice on some runs.</strong> It depends on which replies are lost, and when. PayOnce must always show 0 paid more than once; anything else would be a bug.</li>
          <li>Your live run is a demonstration, not part of our evidence. The numbers on the other pages come from the recorded runs.{labRun && <> One run of this page was recorded, on {when(labRun.date)}: PayOnce paid {number(labRun.payonce.once)} of {number(labRun.payonce.expected)} exactly once, and the naive sender paid {number(labRun.naive.more)} of {number(labRun.naive.expected)} more than once (<a href={raw(labRun.file)}>file</a>).</>}</li>
        </ul>
      </section>
    </>
  );
}
