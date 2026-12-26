import type { Metadata } from "next";
import { Badge, Copy } from "@/components/marks";
import { ScenarioTable } from "@/components/parts";
import { scenarioRows } from "@/lib/evidence";
import { contractUrl, raw, report, reports, runUrl, when } from "@/lib/site";

type Props = { params: Promise<{ run: string }> };
export const dynamicParams = false;
export const generateStaticParams = () => reports.map((r) => ({ run: r.id }));
export const generateMetadata = async ({ params }: Props): Promise<Metadata> => ({ title: `Run of ${when(report((await params).run).data.startedAt)}` });

export default async function RunPage({ params }: Props) {
  const { data, kind, files, id } = report((await params).run);
  return (
    <>
      <p><a href="/app/runs/">All runs</a></p>
      <h1>{kind === "demo" ? "Demo run" : "Chaos run"}: {data.result}</h1>
      <dl className="about box">
        <div><dt>Date</dt><dd><Badge />{when(data.startedAt)} to {when(data.finishedAt!)}</dd></div>
        <div><dt>Command</dt><dd><code>{data.header.command}</code></dd></div>
        <div><dt>Seed</dt><dd><code>{data.options.seed}</code></dd></div>
        <div><dt>Network</dt><dd>{data.network}, {data.amount} XLM for each payment</dd></div>
        <div><dt>Receipt contract</dt><dd><a className="mono" href={contractUrl(data.receiptContract)}>{data.receiptContract}</a><Copy value={data.receiptContract} what="address" /></dd></div>
        <div><dt>Raw files</dt><dd>{files.map((f) => <span key={f} className="file"><a href={raw(f)}>{f.split("/").at(-1)}</a></span>)}</dd></div>
      </dl>
      {data.scenarios.map((s) => (
        <section className="box" key={s.id} aria-labelledby={s.id}>
          <h2 id={s.id}>{s.id}: {s.title}</h2>
          <ScenarioTable rows={scenarioRows(s)} caption={`What the ledger shows for ${s.id}`} />
          <p><a href={runUrl(id, s.id)}>Every recipient and transaction of {s.id}</a></p>
        </section>
      ))}
    </>
  );
}
