import { Seen } from "@/components/seen";

const STEPS = [
  { what: "Write it down", why: "You give each payment a name, such as “December salary, Ada”. PayOnce saves it before it sends anything.",
    rows: [["December salary, Ada", "50 XLM"]], end: "Saved" },
  { what: "Ask Stellar, not the reply", why: "A missing reply proves nothing. PayOnce looks on Stellar itself to see whether the money arrived.",
    rows: [["Reply", "none"]], end: "Asking Stellar" },
  { what: "Retry without risk", why: "Until it knows, it sends the very same signed payment again, and that can only land once. It makes a new one only when the old one can no longer arrive.",
    rows: [["Same payment, sent again", "50 XLM"]], end: "Already paid" },
] as const;

/** Three steps that play one after the other, and end in Stellar's answer. */
export const HowSteps = () => (
  <ol className="failures how">
    {STEPS.map(({ what, why, rows, end }, i) => (
      <Seen as="li" key={what}>
        <div className="scene" aria-hidden="true">
          {rows.map(([a, b]) => <p key={a} className="slip"><span>{a}</span><span className={b === "none" ? "wrong" : undefined}>{b}</span></p>)}
          <p className={i === 2 ? "answer good" : "answer"}>{i === 2 && <small>Stellar answers</small>}{end}</p>
        </div>
        <span className="no" aria-hidden="true">0{i + 1}</span><h3>{what}</h3><p>{why}</p>
      </Seen>
    ))}
  </ol>
);
