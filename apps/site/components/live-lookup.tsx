"use client";

import { useState, type FormEvent } from "react";
import { Badge, Copy } from "@/components/marks";
import { accountUrl, txUrl } from "@/lib/links";
import { LookupProblem, lookUpReceipt, lookUpTx } from "@/lib/lookup";

const RESET = "Testnet is reset from time to time, and then its old payments are gone. So this does not prove that it never existed.";

/** One question at a time. The answer is a list of facts, or a sentence. */
function useLookup() {
  const [answer, setAnswer] = useState<{ text: string; facts?: [string, string, string?][] } | null>(null);
  const [busy, setBusy] = useState(false);
  // Not a form action: React would hold back "Asking testnet" until the answer is there, and then empty the form.
  const submit = (work: (form: FormData) => Promise<{ text: string; facts?: [string, string, string?][] }>) => async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setAnswer({ text: "Asking testnet…" });
    try {
      setAnswer(await work(form));
    } catch (e) {
      setAnswer({ text: e instanceof LookupProblem ? e.message : "The lookup did not work. Try again." });
    }
    setBusy(false);
  };
  const shown = (
    <>
      <div role="status">{answer && <p>{answer.facts && <Badge live />}<strong>{answer.text}</strong></p>}</div>
      {answer?.facts && <dl className="about">{answer.facts.map(([name, value, href]) => <div key={name}><dt>{name}</dt><dd>{href ? <><a className="mono" href={href}>{value}</a><Copy value={value} what={name.toLowerCase()} /></> : value}</dd></div>)}</dl>}
    </>
  );
  return { submit, busy, shown };
}

export function LiveLookup({ contract }: { contract: string }) {
  const tx = useLookup();
  const receipt = useLookup();
  return (
    <div className="grids">
      <div className="search">
        <h3>By transaction hash</h3>
        <form onSubmit={tx.submit(async (form) => {
          const found = await lookUpTx(String(form.get("hash")));
          if (!found) return { text: `Testnet does not know this transaction now. ${RESET}` };
          return {
            text: found.successful ? "It landed and succeeded." : "It landed and failed. It moved no money, but it cost a fee.",
            facts: [["Ledger", String(found.ledger)], ["Time", `${found.at.slice(0, 19).replace("T", " ")} UTC`], ["Sent by", found.payer, accountUrl(found.payer)], ["Fee", `${found.feeStroops.toLocaleString("en-US")} stroops`], ["Transaction", found.hash, txUrl(found.hash)]],
          };
        })}>
          <label htmlFor="live-hash">Transaction hash</label>
          <div className="actions"><input id="live-hash" name="hash" className="mono" autoComplete="off" spellCheck={false} required /><button className="button primary" disabled={tx.busy}>Look up</button></div>
        </form>
        {tx.shown}
      </div>
      <div className="search">
        <h3>By payment ID</h3>
        <form onSubmit={receipt.submit(async (form) => {
          const field = (name: string) => String(form.get(name)).trim();
          const found = await lookUpReceipt({ paymentId: String(form.get("id")), payer: field("payer"), contract: field("contract"), namespace: field("namespace") });
          if (!found) return { text: `The contract holds no receipt for this payment ID and payer. ${RESET}` };
          return { text: "Paid. The contract holds this receipt.", facts: [["Ledger", String(found.ledger)], ["Paid to", found.to, accountUrl(found.to)], ["Amount", found.amount], ["Token contract", found.token]] };
        })}>
          <p>Receipt mode only. In classic mode the ledger holds no payment ID.</p>
          <label htmlFor="live-id">Payment ID</label><input id="live-id" name="id" autoComplete="off" spellCheck={false} required />
          <label htmlFor="live-payer">Payer</label><input id="live-payer" name="payer" className="mono" autoComplete="off" spellCheck={false} placeholder="G…" required />
          <details>
            <summary>Contract and namespace</summary>
            <label htmlFor="live-contract">Receipt contract</label><input id="live-contract" name="contract" className="mono" defaultValue={contract} spellCheck={false} required />
            <label htmlFor="live-namespace">Namespace</label><input id="live-namespace" name="namespace" defaultValue="payonce" spellCheck={false} required />
          </details>
          <p><button className="button primary" disabled={receipt.busy}>Look up</button></p>
        </form>
        {receipt.shown}
      </div>
    </div>
  );
}
