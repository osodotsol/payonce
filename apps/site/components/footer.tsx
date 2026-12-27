import { PhotoCredit } from "@/components/hero-photo";
import { Columns, ColumnsKey } from "@/components/marks";
import { recipientRows } from "@/lib/evidence";
import { REPO, contractUrl, dayOf, latest, runUrl } from "@/lib/site";

const lost = latest.data.scenarios.find((s) => s.id === "S1")!;
const people = recipientRows(lost);

export function Footer() {
  return (
    <footer className="dark">
      <div className="wrap">
        <nav aria-label="Footer" className="foot">
          <ul><li><a href={REPO}>GitHub</a></li><li><a href={contractUrl(latest.data.receiptContract)}>Contract</a></li><li><a href="/app/runs/">Evidence</a></li></ul>
          <ul><li><a href="/docs/">Docs</a></li><li><a href="/app/live/">Watch it live</a></li><li><a href="/app/verify/">Verify</a></li></ul>
          <ul><li>MIT licence</li><li>Built at Stellar Hacks: Full Orbit 2026</li><li>Testnet only. No real funds.</li><li className="small"><PhotoCredit /></li></ul>
        </nav>
        <figure className="bars">
          <figcaption className="small">
            Scenario S1, {dayOf(latest.data.startedAt)}: {lost.title}. The same {people.length} people, paid by two senders. One column is one person. <ColumnsKey /> <a href={runUrl(latest.id, "S1")}>Every transaction</a>
          </figcaption>
          {(["naive", "receipt"] as const).map((sender) => {
            const times = people.map((p) => p.paid[sender]?.length ?? 0);
            const who = sender === "naive" ? "Naive sender" : "PayOnce, receipt mode";
            const again = times.filter((n) => n > 1).length;
            return <div key={sender} className="row"><p className="small"><strong>{who}</strong>: {again} of {times.length} paid more than once</p><Columns who={who} times={times} tallest={Math.max(...times)} step={26} /></div>;
          })}
        </figure>
      </div>
    </footer>
  );
}
