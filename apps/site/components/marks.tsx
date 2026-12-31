// Small marks used on every page, by server and client components alike. No state in here: the copy buttons are
// all served by one listener, components/copy.tsx.

import { txUrl } from "@/lib/links";

/** Live: made or asked now. Recorded: read from evidence/. */
export const Badge = ({ live = false }: { live?: boolean }) => <span className={live ? "badge on" : "badge"}>{live ? "Live" : "Recorded"}</span>;

export const Copy = ({ value, what }: { value: string; what: string }) => (
  <button type="button" className="copy" data-copy={value} aria-label={`Copy ${what} ${value.slice(0, 8)}`} title={`Copy ${what}`}>
    <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M5.5 5.5h8v8h-8zM10.5 5.5v-3h-8v8h3" fill="none" stroke="currentColor" strokeWidth="1.5" /></svg>
  </button>
);

/** Code or settings with a button that copies all of it. `full` is what is copied when only a short form is shown. */
export const CopyBox = ({ children, label, what, full = children }: { children: string; label: string; what: string; full?: string }) => (
  <div className="codebox">
    <button type="button" className="copy copycode" data-copy={full} aria-label={`Copy ${what}`}>{full === children ? "Copy" : "Copy all"}</button>
    <pre tabIndex={0} aria-label={label}><code>{children}</code></pre>
  </div>
);

export const TxLink = ({ hash }: { hash: string }) => (
  <span className="hash"><a className="mono" href={txUrl(hash)} title={hash} aria-label={`Transaction ${hash} on stellar.expert`}>{hash.slice(0, 8)}…</a><Copy value={hash} what="hash" /></span>
);

export const Address = ({ value }: { value: string }) => (
  <span className="hash mono"><span title={value}>{value.slice(0, 6)}…{value.slice(-6)}</span><Copy value={value} what="address" /></span>
);

const STEP = 22; // height of one payment, in pixels

/** One column for each person, as high as the number of times they were paid. The first payment is black, every other one red. */
export function Columns({ who, times, tallest, step = STEP }: { who: string; times: number[]; tallest: number; step?: number }) {
  const more = times.filter((n) => n > 1).length;
  const missing = times.filter((n) => n === 0).length;
  const height = tallest * step;
  return (
    <svg className="columns" viewBox={`0 0 ${times.length * 10} ${height}`} preserveAspectRatio="none" style={{ height, maxWidth: `${times.length * 2.5}rem` }} role="img"
      aria-label={`${who}: ${more} of ${times.length} people were paid more than once, ${missing} not at all`}>
      {times.flatMap((n, i) => (n === 0
        ? [<rect key={`${i}-0`} style={{ "--n": i } as React.CSSProperties} className="nobody" x={i * 10 + 1.5} y={height - 3} width="7" height="3" />]
        : Array.from({ length: n }, (_, k) => <rect key={`${i}-${k}`} style={{ "--n": i } as React.CSSProperties} className={k ? "again" : "owed"} x={i * 10 + 1.5} y={height - (k + 1) * step + 2} width="7" height={step - 2} />)))}
    </svg>
  );
}

/** What the marks in Columns mean. */
export const ColumnsKey = ({ missing = false }: { missing?: boolean }) => (
  <span className="key"><span className="owed">the payment they were owed</span> <span className="again">paid again</span>{missing && <> <span className="nobody">not paid</span></>}</span>
);
