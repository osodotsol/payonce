import type { Metadata } from "next";
import { Badge, Columns, ColumnsKey } from "@/components/marks";
import { Address, PaidCell, ScenarioTable, Scroll, TxLink } from "@/components/parts";
import { SENDER_NAMES, failedTransactions, recipientRows, scenarioRows } from "@/lib/evidence";
import { report, reports, runUrl, when } from "@/lib/site";

type Props = { params: Promise<{ run: string; scenario: string }> };
export const dynamicParams = false;
export const generateStaticParams = () => reports.flatMap((r) => r.data.scenarios.map((s) => ({ run: r.id, scenario: s.id })));
export const generateMetadata = async ({ params }: Props): Promise<Metadata> => ({ title: `${(await params).scenario}, run of ${when(report((await params).run).data.startedAt)}` });

export default async function ScenarioPage({ params }: Props) {
  const { run, scenario } = await params;
  const { data } = report(run);
  const s = data.scenarios.find((x) => x.id === scenario)!;
  const senders = s.runs.map((r) => r.sender);
  const people = recipientRows(s);
  const timesPaid = (x: (typeof senders)[number]) => people.flatMap(({ paid }) => (paid[x] ? [paid[x].length] : []));
  const tallest = Math.max(1, ...senders.flatMap(timesPaid));
  const failed = failedTransactions(s);
  return (
    <>
      <p><a href="/app/runs/">All runs</a> / <a href={runUrl(run)}>{when(data.startedAt)}</a> <Badge /></p>
      <h1>{s.id}: {s.title}</h1>
      <div className="box"><ScenarioTable rows={scenarioRows(s)} caption={`What the ledger shows for ${s.id}`} /></div>
      <section className="box">
      <h2>Each recipient</h2>
      <p>How many times the ledger shows each person being paid. It should be 1×. The links open the transaction on stellar.expert.</p>
      {senders.map((x) => <figure key={x} className="tally"><figcaption>{SENDER_NAMES[x]}</figcaption><Columns who={SENDER_NAMES[x]} times={timesPaid(x)} tallest={tallest} /></figure>)}
      <p>One column is one person. <ColumnsKey missing={senders.flatMap(timesPaid).includes(0)} /></p>
      <Scroll label="Payments to each recipient">
        <table className="recipients">
          <caption>Times paid, for each recipient and sender</caption>
          <thead><tr><th scope="col">Recipient</th>{senders.map((x) => <th scope="col" key={x}>{SENDER_NAMES[x]}</th>)}</tr></thead>
          <tbody>
            {people.map(({ recipient, paid }) => (
              <tr key={recipient} id={recipient}><th scope="row"><Address value={recipient} /></th>{senders.map((x) => <PaidCell key={x} txs={paid[x]} />)}</tr>
            ))}
          </tbody>
        </table>
      </Scroll>
      </section>
      <section className="box">
      <h2>Failed transactions</h2>
      {failed.length ? <ul>{failed.map((t) => <li key={t.hash} id={t.hash}>{SENDER_NAMES[t.sender]}: <TxLink hash={t.hash} />, {t.outcome}</li>)}</ul> : <p>None reached the ledger in this scenario.</p>}
      </section>
    </>
  );
}
