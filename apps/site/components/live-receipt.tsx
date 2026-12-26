"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Badge, Copy } from "@/components/marks";
import type { ReceiptProof } from "@/lib/evidence";
import { accountUrl, contractUrl, txUrl } from "@/lib/links";
import { readReceipt } from "@/lib/lookup";

type Seen = { from: "recorded" } | { from: "reading" } | { from: "live"; ledger: number; paidOnce: boolean; at: string } | { from: "unreachable" };

/** One real receipt, asked of testnet when it comes into view. Until testnet answers, it is the recorded one and says so. */
export function LiveReceipt({ proof }: { proof: ReceiptProof }) {
  const [seen, setSeen] = useState<Seen>({ from: "recorded" });
  const at = useRef<HTMLDivElement>(null);
  const read = useCallback(async () => {
    setSeen({ from: "reading" });
    try {
      const found = await readReceipt(proof);
      setSeen(found ? { from: "live", ...found, at: `${new Date().toISOString().slice(0, 19).replace("T", " ")} UTC` } : { from: "unreachable" });
    } catch {
      setSeen({ from: "unreachable" });
    }
  }, [proof]);
  useEffect(() => {
    const watch = new IntersectionObserver(([entry]) => {
      if (!entry?.isIntersecting) return;
      watch.disconnect();
      void read();
    });
    watch.observe(at.current!);
    return () => watch.disconnect();
  }, [read]);

  const live = seen.from === "live";
  const recorded = `${proof.startedAt.slice(0, 16).replace("T", " ")} UTC`;
  const rows: [string, string, string?][] = [
    ["Contract", proof.contract, contractUrl(proof.contract)], ["Payer", proof.payer, accountUrl(proof.payer)], ["Payment key", proof.key],
    ["Transaction", proof.hash, txUrl(proof.hash)], ["Ledger", String(live ? seen.ledger : proof.ledger)],
  ];
  return (
    <div className="panel dark" ref={at}>
      <p><Badge live={live} /></p>
      <h3>One payment that two servers sent</h3>
      <dl>
        {rows.map(([name, value, href]) => (
          <div key={name}><dt>{name}</dt><dd>{href ? <a className="mono" href={href} title={value}>{value}</a> : <span className="mono" title={value}>{value}</span>}{value.length > 20 && <Copy value={value} what={name.toLowerCase()} />}</dd></div>
        ))}
        <div><dt>Verdict</dt><dd>{live && !seen.paidOnce ? <span className="verdict wrong">Does not match our record</span> : <span className="verdict good">Paid once</span>}</dd></div>
        <div><dt>{live ? "Read" : "Recorded"}</dt><dd>{live ? seen.at : recorded}</dd></div>
      </dl>
      <p className="small" role="status">
        {seen.from === "reading" && "Asking testnet…"}
        {seen.from === "unreachable" && "Testnet did not show this receipt just now, so this is our record of it. Receipts last about a month, and testnet is reset from time to time."}
        {live && "Your browser asked the contract and Horizon just now."}
      </p>
      <p className="small">The second server&apos;s transaction was <a href={txUrl(proof.refused.hash)}>refused in ledger {proof.refused.ledger}</a>. It moved no money.</p>
      <button type="button" className="button" onClick={read} disabled={seen.from === "reading"}>Read it again</button>
    </div>
  );
}
