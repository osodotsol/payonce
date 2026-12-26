import { TxLink } from "@/components/marks";
import type { Kill } from "@/lib/evidence";

const Paid = ({ payment, n }: { payment: Kill["payments"][number]; n: number }) => (
  <li><span>Payment {n} lands, ledger {payment.ledger}</span><TxLink hash={payment.hash} /></li>
);

/** The recorded console kill, in the order it happened. `open` shows every payment at once. */
export function KillTimeline({ kill, open = false }: { kill: Kill; open?: boolean }) {
  const early = kill.payments.filter((p) => p.early);
  const late = kill.payments.filter((p) => !p.early);
  const shown = open ? late.length : 3;
  return (
    <>
      <ol className="timeline">
        {kill.setup.map((t) => <li key={t.hash}><span>Recipient accounts created, ledger {t.ledger}</span><TxLink hash={t.hash} /></li>)}
        <li><span>{kill.before.expected} payments saved, before anything is sent</span></li>
        {early.map((p, i) => <Paid key={p.hash} payment={p} n={i + 1} />)}
        <li className="event"><span>Process killed ({kill.signal})</span></li>
        <li><span>Horizon counts {kill.before.paidOnce} of {kill.before.expected} paid, ledger {kill.before.atLedger}</span></li>
        <li className="event"><span>A new process starts and goes on with the list</span></li>
        {late.slice(0, shown).map((p, i) => <Paid key={p.hash} payment={p} n={early.length + i + 1} />)}
      </ol>
      {late.length > shown && <details><summary>{late.length - shown} more payments</summary><ol className="timeline">{late.slice(shown).map((p, i) => <Paid key={p.hash} payment={p} n={early.length + shown + i + 1} />)}</ol></details>}
      <ol className="timeline" style={{ marginTop: 0 }}>
        <li className="event"><span>Horizon counts {kill.after.paidOnce} of {kill.after.expected}, each paid once, ledger {kill.after.atLedger}</span></li>
        <li><span>The same list is sent again. Still {kill.again.paidOnce}, each once, ledger {kill.again.atLedger}</span></li>
      </ol>
    </>
  );
}
