import type { Metadata } from "next";
import { Lab } from "@/components/lab";
import { recordedLab } from "@/lib/site";

export const metadata: Metadata = { title: "Watch it live" };

export default function LivePage() {
  return (
    <>
      <h1>Watch it live</h1>
      <p className="lead">Two apps pay the same five people, while some of the network&apos;s replies get lost. One simply tries again. The other uses PayOnce. Then we look on Stellar to see who was really paid.</p>
      <Lab replay={recordedLab} />
      <section className="box" aria-labelledby="about">
        <h2 id="about">What you are looking at</h2>
        <ul className="plain">
          <li><strong>Without PayOnce:</strong> a simple app of ours. When no reply comes, it believes that nothing was sent, and pays again. How many people it pays twice changes from run to run, and can be none.</li>
          <li><strong>With PayOnce:</strong> the app asks Stellar what happened before it does anything else.</li>
          <li><strong>Live</strong> means that the payments are made when you press the button. Open any of them to see it on Stellar.</li>
          <li><strong>Recorded</strong> means an earlier run. You see one when somebody else&apos;s run is going, or when today&apos;s live runs are used up.</li>
          <li>Want to see a crash? <a href="/app/replay/">Replay one</a>.</li>
        </ul>
      </section>
    </>
  );
}
