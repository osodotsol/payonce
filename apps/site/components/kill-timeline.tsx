import { TxLink } from "@/components/marks";
import type { Kill } from "@/lib/evidence";

const Paid = ({ payment, n }: { payment: Kill["payments"][number]; n: number }) => (
  <li><span>Payment {n} arrives</span><TxLink hash={payment.hash} /></li>
);

/** The recorded console kill, in the order it happened. `open` shows every payment at once. */
export function KillTimeline({ kill, open = false }: { kill: Kill; open?: boolean }) {
  const early = kill.payments.filter((p) => p.early);
  const late = kill.payments.filter((p) => !p.early);
  const shown = open ? late.length : 3;
  return (
    <>
      <ol className="timeline">
        {kill.setup.map((t) => <li key={t.hash}><span>Accounts for the {kill.before.expected} people are created</span><TxLink hash={t.hash} /></li>)}
        <li><span>{kill.before.expected} payments saved, before anything is sent</span></li>
        {early.map((p, i) => <Paid key={p.hash} payment={p} n={i + 1} />)}
        <li className="event bad"><span>The app is killed</span></li>
        <li><span>Stellar shows {kill.before.paidOnce} of {kill.before.expected} people paid</span></li>
        <li className="event"><span>The app starts again and goes on with the list</span></li>
        {late.slice(0, shown).map((p, i) => <Paid key={p.hash} payment={p} n={early.length + i + 1} />)}
      </ol>
      {late.length > shown && <details><summary>{late.length - shown} more payments</summary><ol className="timeline">{late.slice(shown).map((p, i) => <Paid key={p.hash} payment={p} n={early.length + shown + i + 1} />)}</ol></details>}
      <ol className="timeline" style={{ marginTop: 0 }}>
        <li className="event"><span>Stellar shows {kill.after.paidOnce} of {kill.after.expected} people paid, each once</span></li>
        <li><span>The same list is sent again. Still {kill.again.paidOnce} people, each paid once</span></li>
      </ol>
    </>
  );
}

const SHOWN = 2;

/** Some payments in a row: the first ones, and the others behind "+n more". `from` is how many came before them. */
const Some = ({ payments, from }: { payments: Kill["payments"]; from: number }) => (
  <>
    {payments.slice(0, SHOWN).map((p, i) => <Paid key={p.hash} payment={p} n={from + i + 1} />)}
    {payments.length > SHOWN && (
      <li className="more"><details><summary>+{payments.length - SHOWN} more</summary><ol className="timeline">{payments.slice(SHOWN).map((p, i) => <Paid key={p.hash} payment={p} n={from + SHOWN + i + 1} />)}</ol></details></li>
    )}
  </>
);

/** The same kill in a few lines, for the landing page. */
export function KillInShort({ kill }: { kill: Kill }) {
  const early = kill.payments.filter((p) => p.early);
  return (
    <ol className="timeline">
      <Some payments={early} from={0} />
      <li className="event bad"><span>The app is killed, {kill.before.paidOnce} of {kill.before.expected} paid</span></li>
      <Some payments={kill.payments.filter((p) => !p.early)} from={early.length} />
      <li className="event good"><span>{kill.after.paidOnce} of {kill.after.expected}, each paid once</span></li>
    </ol>
  );
}
