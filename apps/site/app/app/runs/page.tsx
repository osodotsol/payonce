import type { Metadata } from "next";
import { Scroll } from "@/components/parts";
import { LiveLookup } from "@/components/live-lookup";
import { Search } from "@/components/search";
import { totals } from "@/lib/evidence";
import { latest, live, number, raw, reports, runUrl, when } from "@/lib/site";

export const metadata: Metadata = { title: "Runs" };

export default function RunsPage() {
  return (
    <>
      <h1>Runs</h1>
      <p className="lead">Every payment of our recorded testnet runs, with its transaction. Counted from Horizon, Stellar&apos;s public ledger server, not from what a sender says about itself.</p>
      <Search />
      <section className="box" aria-labelledby="runs">
        <h2 id="runs">Full runs</h2>
        <Scroll label="Recorded runs">
          <table>
            <thead><tr><th scope="col">Run</th><th scope="col">Result</th><th scope="col">PayOnce, where it protects</th><th scope="col">PayOnce, S5c (not protected)</th><th scope="col">Naive sender</th></tr></thead>
            <tbody>
              {reports.map((r) => {
                const t = totals(r.data);
                const cell = (s: typeof t.naive) => (s.payments ? `${number(s.more)} of ${number(s.payments)} paid more than once, ${number(s.missing)} missing` : "not run");
                return (
                  <tr key={r.id}>
                    <th scope="row"><a href={runUrl(r.id)}>{r.kind === "demo" ? "Demo" : "Chaos run"}, {when(r.data.startedAt)}</a></th>
                    <td>{r.data.result}</td><td>{cell(t.payonce)}</td><td>{cell(t.unprotected)}</td><td>{cell(t.naive)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </Scroll>
        <p>The naive sender is our own example, not any project&apos;s code. Its counts change from run to run. The pass rules were written before the live runs: <a href={raw("PROTOCOL-chaos.txt")}>chaos run</a>, <a href={raw("PROTOCOL-demo.txt")}>demo</a>.</p>
      </section>
      <section className="box" aria-labelledby="live">
        <h2 id="live">Live checks</h2>
        <p>Each tests one thing on testnet and ends in PASS or FAIL.</p>
        <Scroll label="Live checks">
          <table>
            <thead><tr><th scope="col">Check</th><th scope="col">Result</th><th scope="col">What it shows</th><th scope="col">Transactions</th></tr></thead>
            <tbody>{live.map((r) => <tr key={r.name}><th scope="row"><a href={raw(r.file)}>{r.script}</a><span className="small" style={{ display: "block", fontWeight: 400 }}>{when(r.startedAt)}</span></th><td className={r.result === "PASS" ? "" : "wrong"}>{r.result}</td><td>{r.proves}</td><td>{number(r.transactions.length)}</td></tr>)}</tbody>
          </table>
        </Scroll>
      </section>
      <section aria-labelledby="lookup">
        <h2 id="lookup">Look up any payment, live</h2>
        <p>Your browser asks Stellar&apos;s public testnet servers directly, now. It is not one of our records. Testnet is reset from time to time: after a reset, old payments cannot be found here, ours included.</p>
        <LiveLookup contract={latest.data.receiptContract} />
      </section>
      <p style={{ marginTop: "2.5rem" }}>To make the counts again yourself: <a href="/app/verify/">Verify it yourself</a>. The checksums of every file: <a href={raw("SHA256SUMS")}>SHA256SUMS</a>.</p>
    </>
  );
}
