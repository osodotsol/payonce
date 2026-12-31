"use client";

import { useRef, useState, type FormEvent } from "react";
import type { AccountCheck } from "../../../chaos/audit/check-account.mjs";
import { Address, Badge, TxLink } from "@/components/marks";
import type { CheckedExample } from "@/lib/evidence";

/** Enough to look at on a page. The command line lists all of them. */
const shown = 50;

/** The counts of one check, in one line of figures. */
const Found = ({ live = false, payments, strong, weak }: { live?: boolean; payments: number; strong: number; weak: number }) => (
  <div className="found">
    <p><Badge live={live} /> {live ? "This account" : "An example account"}</p>
    <dl><div><dt>possible duplicates</dt><dd className={strong + weak ? "wrong" : ""}>{(strong + weak).toLocaleString("en-US")}</dd></div><div><dt>payments sent</dt><dd>{payments.toLocaleString("en-US")}</dd></div></dl>
  </div>
);

/** `example` is a testnet account that paid people twice. In a card there are no dates, and the result is short. */
export function CheckAccount({ example, card = false }: { example: CheckedExample; card?: boolean }) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [result, setResult] = useState<AccountCheck | null>(null);

  const first = result?.possibleDuplicates[0];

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
      const found = await checkAccount(field("account"), { network: "testnet", from: field("from") || undefined, to: field("to") || undefined, windowMinutes: Number(field("window") || 10), tries: 3 });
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
    <div>
      <form onSubmit={submit} className={card ? "tight" : undefined}>
        <label htmlFor="check-account">Account address</label>
        <div className="actions">
          <input ref={input} id="check-account" name="account" className="mono" autoComplete="off" spellCheck={false} placeholder="G…" required />
          <button className="button primary" disabled={busy}>{busy ? "Reading…" : "Check"}</button>
          <button type="button" className="button" disabled={busy} title="A testnet account that paid people twice" onClick={() => { if (input.current) { input.current.value = example.account; input.current.form?.requestSubmit(); } }}>Try an example</button>
        </div>
        {!card && (
          <details>
            <summary>Dates and window</summary>
            <label htmlFor="check-from">From (UTC)</label><input id="check-from" name="from" type="date" />
            <label htmlFor="check-to">To, that day included (UTC)</label><input id="check-to" name="to" type="date" />
            <label htmlFor="check-window">Window for a strong result, in minutes</label><input id="check-window" name="window" type="number" min="1" max="525600" defaultValue="10" required />
          </details>
        )}
      </form>
      <div role="status" className={card && result ? "hidden" : "said"}>{message && <p><strong>{message}</strong></p>}</div>
      {card && !result && !message && <Found {...example} />}
      {result && (
        <>
          {card ? <Found live payments={result.payments} strong={result.summary.strong} weak={result.summary.weak} /> : <p><Badge live /> {result.payments.toLocaleString("en-US")} payments sent, in {result.operationsRead.toLocaleString("en-US")} operations read from Stellar.</p>}
          {!result.complete && <p><strong>Not complete:</strong> only the newest {result.operationsRead.toLocaleString("en-US")} operations were read. Choose a shorter range.</p>}
          {card && first && <p className="small foundone">Such as {first.count} payments of {first.amount} {first.asset === "native" ? "XLM" : first.asset.split(":")[0]} to one person. <a href="/app/check/">See all</a></p>}
          {!card && result.possibleDuplicates.length > 0 && (
            <>
              <ul className="hits">
                {result.possibleDuplicates.slice(0, shown).map((d) => (
                  <li key={[d.recipient, d.recipientMuxed, d.asset, d.amount].join()}>
                    <span className="strength">{d.strength === "strong" ? "Strong" : "Weak"}</span> {d.count} payments of {d.amount} {d.asset === "native" ? "XLM" : <span title={d.asset}>{d.asset.split(":")[0]}</span>} to <Address value={d.recipient} />
                    <div className="small">{d.reasons.map((r) => r.text).join("; ")}</div>
                    {d.payments.map((p, i) => <div key={`${p.hash}${i}`}><span className="quiet">{p.at.slice(0, 19).replace("T", " ")} UTC </span><TxLink hash={p.hash} /></div>)}
                  </li>
                ))}
              </ul>
              {result.possibleDuplicates.length > shown && <p>The first {shown} of {result.possibleDuplicates.length}. The command below lists all of them.</p>}
              <p className="small">{result.note}</p>
            </>
          )}
        </>
      )}
    </div>
  );
}
