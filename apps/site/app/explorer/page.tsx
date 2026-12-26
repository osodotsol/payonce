import type { Metadata } from "next";
import { Code, Scroll } from "@/components/parts";
import { LiveLookup } from "@/components/live-lookup";
import { Search } from "@/components/search";
import { totals } from "@/lib/evidence";
import { latest, number, raw, reports, when } from "@/lib/site";

export const metadata: Metadata = { title: "Evidence" };

export default function Explorer() {
  return (
    <>
      <h1>Evidence</h1>
      <p className="lead">Every payment of our recorded testnet runs, with its transaction. Counted from Horizon, Stellar&apos;s public ledger server, not from what a sender says about itself.</p>
      <Search />
      <section aria-labelledby="runs">
        <h2 id="runs">Runs</h2>
        <Scroll label="Recorded runs">
          <table>
            <thead><tr><th scope="col">Run</th><th scope="col">Result</th><th scope="col">PayOnce, where it protects</th><th scope="col">PayOnce, S5c (not protected)</th><th scope="col">Naive sender</th></tr></thead>
            <tbody>
              {reports.map((r) => {
                const t = totals(r.data);
                const cell = (s: typeof t.naive) => (s.payments ? `${number(s.more)} of ${number(s.payments)} paid more than once, ${number(s.missing)} missing` : "not run");
                return (
                  <tr key={r.id}>
                    <th scope="row"><a href={`/explorer/${r.id}/`}>{r.kind === "demo" ? "Demo" : "Chaos run"}, {when(r.data.startedAt)}</a></th>
                    <td>{r.data.result}</td><td>{cell(t.payonce)}</td><td>{cell(t.unprotected)}</td><td>{cell(t.naive)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </Scroll>
        <p>The naive sender is our own example, not any project&apos;s code. Its counts change from run to run. The pass rules were written before the live runs: <a href={raw("PROTOCOL-chaos.txt")}>chaos run</a>, <a href={raw("PROTOCOL-demo.txt")}>demo</a>.</p>
      </section>
      <section aria-labelledby="lookup">
        <h2 id="lookup">Look up any payment, live</h2>
        <p>Your browser asks Stellar&apos;s public testnet servers directly, now. It is not one of our records. Testnet is reset from time to time: after a reset, old payments cannot be found here, ours included.</p>
        <LiveLookup contract={latest.data.receiptContract} />
      </section>
      <section aria-labelledby="check">
        <h2 id="check">Check any testnet account</h2>
        <p>Which payments of an account look like one payment made more than once? <a href="/explorer/check/">Check an account</a>.</p>
      </section>
      <section aria-labelledby="verify">
        <h2 id="verify">How to verify it yourself</h2>
        <p>In the repo, with Node 24. You need no key and no account, not even <code>npm install</code>.</p>
        <Code label="Command to verify against the public ledger">npm run verify</Code>
        <p>This checks that no evidence file has changed, counts the payments of the newest chaos run and of the demo again, and compares every transaction in them with Horizon. The last line should be <code>VERIFY OK</code>.</p>
        <Code label="Command to verify without a network">npm run verify -- --offline</Code>
        <p>The same without the network: checksums and counts only. Change one character in any file in <code>evidence/</code> and run it again. It should end in <code>VERIFY FAILED</code>.</p>
        <p>The checksums: <a href={raw("SHA256SUMS")}>SHA256SUMS</a>. Testnet is reset from time to time. After a reset the old transactions are gone, and the online check fails for that reason.</p>
      </section>
    </>
  );
}
