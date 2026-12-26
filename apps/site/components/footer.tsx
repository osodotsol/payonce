import { Columns, ColumnsKey } from "@/components/marks";
import { recipientRows } from "@/lib/evidence";
import { REPO, contractUrl, dayOf, latest, runUrl } from "@/lib/site";

const race = latest.data.scenarios.find((s) => s.id === "S5b")!;
const people = recipientRows(race);

export function Footer() {
  return (
    <footer className="dark">
      <div className="wrap">
        <nav aria-label="Footer" className="foot">
          <ul><li><a href={REPO}>GitHub</a></li><li><a href={contractUrl(latest.data.receiptContract)}>Contract</a></li><li><a href="/app/runs/">Evidence</a></li></ul>
          <ul><li><a href="/docs/">Docs</a></li><li><a href="/app/live/">Watch it live</a></li><li><a href="/app/verify/">Verify</a></li></ul>
          <ul><li>MIT licence</li><li>Built at Stellar Hacks: Full Orbit 2026</li><li>Testnet only. No real funds.</li></ul>
        </nav>
        <figure className="bars">
          <figcaption className="small">
            Two servers paid the same {people.length} people on {dayOf(latest.data.startedAt)}, once with a naive sender, once with PayOnce in receipt mode. One bar is one person. <ColumnsKey /> <a href={runUrl(latest.id, "S5b")}>Every transaction</a>
          </figcaption>
          {(["naive", "receipt"] as const).map((sender) => {
            const times = people.map((p) => p.paid[sender]?.length ?? 0);
            return <Columns key={sender} who={sender === "naive" ? "Naive sender" : "PayOnce, receipt mode"} times={times} tallest={Math.max(...times)} step={sender === "naive" ? 58 : 40} />;
          })}
        </figure>
      </div>
    </footer>
  );
}
