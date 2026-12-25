// The payment lifecycle. The table under it on the page holds every step, for those who cannot see this.

const BOXES: [name: string, x: number, y: number, kind?: string][] = [
  ["INTENT_SAVED", 20, 30], ["SIGNED", 220, 30], ["SENT", 420, 30], ["CONFIRMED", 620, 30, "good"],
  ["PROVEN_DEAD", 320, 170], ["NEEDS_ATTENTION", 620, 170, "bad"],
];

export function StateDiagram() {
  return (
    <div className="scroll" role="region" aria-label="Diagram of the payment states" tabIndex={0}>
      <svg className="diagram" viewBox="0 0 800 250" role="img" aria-labelledby="dt dd">
        <title id="dt">The states of a payment</title>
        <desc id="dd">INTENT_SAVED leads to SIGNED, then SENT. From SENT a payment ends as CONFIRMED or NEEDS_ATTENTION, or becomes PROVEN_DEAD, from which a new transaction is signed. While it can still land, SENT repeats with the same bytes. Rarer steps are in the table below.</desc>
        <defs><marker id="tip" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="8" markerHeight="8" orient="auto-start-reverse"><path d="M0 0 8 4 0 8z" /></marker></defs>
        <g className="lines">
          <path d="M160 52H218" /><path d="M360 52H418" /><path d="M560 52H618" />
          <path d="M470 74 410 168" /><path d="M370 168 300 76" /><path d="M530 74 640 168" />
          <path d="M455 30C455 0 525 0 525 28" />
        </g>
        {BOXES.map(([name, x, y, kind]) => (
          <g key={name} className={kind ?? "open"}><rect x={x} y={y} width="140" height="44" rx="4" /><text x={x + 70} y={y + 27}>{name}</text></g>
        ))}
        <g className="notes">
          <text x="189" y="92">sign, save</text><text x="389" y="20">send</text><text x="589" y="44">found</text>
          <text x="535" y="14" textAnchor="start">same bytes again</text><text x="462" y="128" textAnchor="start">expired</text>
          <text x="312" y="128" textAnchor="end">new transaction</text><text x="604" y="128" textAnchor="start">cannot be paid</text>
        </g>
      </svg>
    </div>
  );
}
