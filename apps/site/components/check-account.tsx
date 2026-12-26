"use client";

import { useState, type FormEvent } from "react";
import type { AccountCheck } from "../../../chaos/audit/check-account.mjs";
import { txUrl } from "@/lib/links";

/** Enough to look at on a page. The command line lists all of them. */
const SHOWN = 50;

export function CheckAccount() {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [result, setResult] = useState<AccountCheck | null>(null);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const field = (name: string) => String(form.get(name) ?? "").trim();
    setBusy(true);
    setResult(null);
    setMessage("Reading the account from testnet…");
    // Large, so it is only loaded when somebody asks.
    const { CheckAccountInput, checkAccount } = await import("../../../chaos/audit/check-account.mjs");
    try {
      const found = await checkAccount(field("account"), { network: "testnet", from: field("from") || undefined, to: field("to") || undefined, windowMinutes: Number(field("window")), tries: 3 });
      const { strong, weak } = found.summary;
      setResult(found);
      setMessage(strong + weak ? `Possible duplicates: ${strong} strong, ${weak} weak.` : "No possible duplicates found.");
    } catch (e) {
      const text = e instanceof Error ? e.message : "";
      setMessage(e instanceof CheckAccountInput || text.startsWith("Horizon does not know") ? `${text[0]?.toUpperCase()}${text.slice(1)}.` : "Testnet's server did not give an answer. Try again in a moment.");
    }
    setBusy(false);
  }

  return (
    <div className="search">
      <form onSubmit={submit}>
        <label htmlFor="check-account">Account address</label>
        <input id="check-account" name="account" className="mono" autoComplete="off" spellCheck={false} placeholder="G…" required />
        <details>
          <summary>Dates and window</summary>
          <label htmlFor="check-from">From (UTC)</label><input id="check-from" name="from" type="date" />
          <label htmlFor="check-to">To, that day included (UTC)</label><input id="check-to" name="to" type="date" />
          <label htmlFor="check-window">Window for a strong result, in minutes</label><input id="check-window" name="window" type="number" min="1" max="525600" defaultValue="10" required />
        </details>
        <p><button className="button primary" disabled={busy}>{busy ? "Reading…" : "Check"}</button></p>
      </form>
      <div role="status">{message && <p><strong>{message}</strong></p>}</div>
      {result && (
        <>
          <p>{result.payments.toLocaleString("en-US")} payments sent, in {result.operationsRead.toLocaleString("en-US")} operations read from Horizon.</p>
          {!result.complete && <p><strong>Not complete:</strong> only the newest {result.operationsRead.toLocaleString("en-US")} operations were read. Choose a shorter range.</p>}
          {result.possibleDuplicates.length > 0 && (
            <>
              <p>{result.note}</p>
              <div className="scroll" role="region" aria-label="Possible duplicates" tabIndex={0}>
                <table>
                  <thead><tr><th scope="col">Recipient</th><th scope="col">Strength and reason</th><th scope="col">Amount</th><th scope="col">Count</th><th scope="col">Transactions (UTC)</th></tr></thead>
                  <tbody>
                    {result.possibleDuplicates.slice(0, SHOWN).map((d) => (
                      <tr key={[d.recipient, d.recipientMuxed, d.asset, d.amount].join()}>
                        <th scope="row" className="mono" title={d.recipient}>{d.recipient.slice(0, 6)}…{d.recipient.slice(-6)}</th>
                        <td><strong>{d.strength}</strong>: {d.reasons.map((r) => r.text).join("; ")}</td>
                        <td>{d.amount} {d.asset === "native" ? "XLM" : <span title={d.asset}>{d.asset.split(":")[0]}</span>}</td>
                        <td>{d.count}</td>
                        <td>{d.payments.map((p, i) => <div key={`${p.hash}${i}`}>{p.at.slice(0, 19).replace("T", " ")} <a className="mono" href={txUrl(p.hash)} aria-label={`Transaction ${p.hash} on stellar.expert`}>{p.hash.slice(0, 8)}…</a></div>)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {result.possibleDuplicates.length > SHOWN && <p>The first {SHOWN} of {result.possibleDuplicates.length}. The command below lists all of them.</p>}
            </>
          )}
        </>
      )}
    </div>
  );
}
