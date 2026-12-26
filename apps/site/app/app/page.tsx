import { CountUp } from "@/components/count-up";
import { Badge, Copy, TxLink } from "@/components/marks";
import { totals } from "@/lib/evidence";
import { contractUrl, latest, live, number, raw, receiptTtl, reports, runUrl, transactions, when } from "@/lib/site";

const WHO: Record<string, string> = { naive: "Naive sender", payonce: "PayOnce" };

export default function Overview() {
  const { payonce, unprotected } = totals(latest.data);
  const newest = live[0]!;
  const contract = latest.data.receiptContract;
  const ttl = receiptTtl();
  // How often this sender had paid this person up to and including each transaction.
  const seen = new Map<string, number>();
  const rows = [...newest.transactions].sort((a, b) => a.ledger - b.ledger).map((t) => {
    const key = `${t.sender} ${t.recipient}`;
    const n = (seen.get(key) ?? 0) + 1;
    seen.set(key, n);
    return { ...t, n };
  });
  return (
    <>
      <h1>Every payment, once.</h1>
      <p className="lead">What our recorded testnet runs show, and the tools to check it yourself.</p>
      <div className="actions"><a className="button primary" href="/app/live/">Watch it live</a><a className="button" href="/app/verify/">Re-check the evidence</a></div>

      <div className="tiles">
        <div className="tile dark"><h2 className="tiletitle">PayOnce paid twice</h2><p className="figure">{number(payonce.more)}</p><p className="small">of {number(payonce.payments)} payments, newest full run</p></div>
        <div className="tile"><h2 className="tiletitle">Recorded runs</h2><p className="figure"><CountUp value={reports.length + live.length} /></p><p className="small">all on testnet</p></div>
        <div className="tile"><h2 className="tiletitle">Transactions</h2><p className="figure"><CountUp value={transactions} /></p><p className="small">each with its hash</p></div>
        <div className="tile"><h2 className="tiletitle">Contract</h2><p className="figure mono"><a href={contractUrl(contract)} title={contract}>{contract.slice(0, 5)}…{contract.slice(-5)}</a></p><p className="small">receipt contract <Copy value={contract} what="address" /></p></div>
      </div>
      <p className="small" style={{ marginTop: "1rem" }}>Not in the first figure: classic mode with two separate stores, which is not protected. There {number(unprotected.more)} of {number(unprotected.payments)} were <a href={runUrl(latest.id, "S5c")}>paid twice</a>.</p>

      <div className="duo">
        <section className="box" aria-labelledby="newest">
          <h2 id="newest">Latest live run</h2>
          <p><Badge /> {when(newest.startedAt)}, result {newest.result}. {newest.proves}</p>
          <ol className="timeline">
            {rows.map((t) => {
              const who = t.sender ? WHO[t.sender] : null;
              return (
                <li key={t.hash} className={t.n > 1 || t.status !== "SUCCESS" ? "bad" : undefined}>
                  <span>{who && t.recipient ? `${who} pays ${t.recipient.slice(0, 5)}…${t.recipient.slice(-4)}${t.n > 1 ? ", again" : ""}` : "Transaction"}{t.status !== "SUCCESS" && " (failed)"}, ledger {t.ledger}</span><TxLink hash={t.hash} />
                </li>
              );
            })}
          </ol>
          <p style={{ marginTop: "1rem" }}><a href={raw(newest.file)}>The full record</a></p>
        </section>
        <section className="box" aria-labelledby="contract">
          <h2 id="contract">Receipt contract</h2>
          <dl className="about stack">
            <div><dt>Address</dt><dd><a className="mono" href={contractUrl(contract)}>{contract}</a><Copy value={contract} what="address" /></dd></div>
            <div><dt>Functions</dt><dd><code>pay</code>, <code>receipt</code></dd></div>
            <div><dt>Refuses a second payment with</dt><dd><code>AlreadyPaid</code></dd></div>
            <div><dt>Keeps a receipt for</dt><dd>about {number(ttl.days)} days ({number(ttl.ledgers)} ledgers)</dd></div>
            <div><dt>Network</dt><dd>Stellar testnet</dd></div>
          </dl>
        </section>
      </div>
    </>
  );
}
