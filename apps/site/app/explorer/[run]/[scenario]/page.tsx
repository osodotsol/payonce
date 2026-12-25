import type { Metadata } from "next";
import { PaidCell, ScenarioTable, Scroll, TxLink } from "@/components/parts";
import { SENDER_NAMES, failedTransactions, recipientRows, scenarioRows } from "@/lib/evidence";
import { report, reports, when } from "@/lib/site";

type Props = { params: Promise<{ run: string; scenario: string }> };
export const dynamicParams = false;
export const generateStaticParams = () => reports.flatMap((r) => r.data.scenarios.map((s) => ({ run: r.id, scenario: s.id })));
export const generateMetadata = async ({ params }: Props): Promise<Metadata> => ({ title: `${(await params).scenario}, run of ${when(report((await params).run).data.startedAt)}` });

export default async function ScenarioPage({ params }: Props) {
  const { run, scenario } = await params;
  const { data } = report(run);
  const s = data.scenarios.find((x) => x.id === scenario)!;
  const senders = s.runs.map((r) => r.sender);
  const failed = failedTransactions(s);
  return (
    <>
      <p><a href="/explorer/">All runs</a> / <a href={`/explorer/${run}/`}>{when(data.startedAt)}</a></p>
      <h1>{s.id}: {s.title}</h1>
      <ScenarioTable rows={scenarioRows(s)} caption={`What the ledger shows for ${s.id}`} />
      <h2>Each recipient</h2>
      <p>How many times the ledger shows each person being paid. It should be 1×. The links open the transaction on stellar.expert.</p>
      <Scroll label="Payments to each recipient">
        <table className="recipients">
          <caption>Times paid, for each recipient and sender</caption>
          <thead><tr><th scope="col">Recipient</th>{senders.map((x) => <th scope="col" key={x}>{SENDER_NAMES[x]}</th>)}</tr></thead>
          <tbody>
            {recipientRows(s).map(({ recipient, paid }) => (
              <tr key={recipient} id={recipient}><th scope="row" className="mono" title={recipient}>{recipient.slice(0, 6)}…{recipient.slice(-6)}</th>{senders.map((x) => <PaidCell key={x} txs={paid[x]} />)}</tr>
            ))}
          </tbody>
        </table>
      </Scroll>
      <h2>Failed transactions</h2>
      {failed.length ? <ul>{failed.map((t) => <li key={t.hash} id={t.hash}>{SENDER_NAMES[t.sender]}: <TxLink hash={t.hash} />, {t.outcome}</li>)}</ul> : <p>None reached the ledger in this scenario.</p>}
    </>
  );
}
