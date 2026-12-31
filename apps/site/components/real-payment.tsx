"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import type { ReceiptProof } from "@/lib/evidence";
import { accountUrl, txUrl } from "@/lib/links";
import { readTries, type Tries } from "@/lib/lookup";

const short = (v: string) => `${v.slice(0, 6)}…${v.slice(-6)}`;

/** One real payment that two servers sent, read from Stellar by the visitor's browser. A row is empty until its own answer is here,
    and stays empty if none comes: nothing recorded is ever shown as read. */
export function RealPayment({ proof }: { proof: ReceiptProof }) {
  const [state, setState] = useState<"waiting" | "reading" | "done" | "failed">("waiting");
  const [seen, setSeen] = useState<Tries>({});
  const at = useRef<HTMLDivElement>(null);
  const read = useCallback(async () => {
    setState("reading");
    setSeen({});
    try {
      await readTries(proof, (part) => setSeen((old) => ({ ...old, ...part })));
      setState("done");
    } catch {
      setState("failed");
    }
  }, [proof]);
  useEffect(() => {
    const watch = new IntersectionObserver(([entry]) => {
      if (!entry?.isIntersecting) return;
      watch.disconnect();
      void read();
    }, { threshold: 0.3 });
    watch.observe(at.current!);
    return () => watch.disconnect();
  }, [read]);

  const see = (hash: string) => <a href={txUrl(hash)}>See it on Stellar</a>;
  const rows: [string, ReactNode][] = [
    ["To", seen.to && <a className="mono" href={accountUrl(seen.to)} title={seen.to}>{short(seen.to)}</a>],
    ["Amount", seen.amount && `${seen.amount} test XLM`],
    ["First try", seen.first && <><span className="verdict good">Arrived</span> {see(proof.hash)}</>],
    ["Second try", seen.refused && <><span className="verdict wrong">Refused</span> {see(proof.refused.hash)}</>],
    ["Result", state === "done" && <span className="verdict good">Paid once</span>],
  ];
  return (
    <div className="panel dark real" ref={at}>
      <dl>
        {rows.map(([name, value]) => <div key={name}><dt>{name}</dt><dd>{value ? <span className="filled">{value}</span> : <span className={state === "failed" ? "small" : "blank"}>{state === "failed" ? "No answer" : <span className="hidden">Reading</span>}</span>}</dd></div>)}
      </dl>
      <p role="status">
        {state === "done" ? "The second try was refused. It moved no money." : state === "failed" ? "Stellar did not give a full answer just now. Try again in a moment." : "Reading from Stellar…"}
      </p>
      <button type="button" className="button" onClick={read} disabled={state === "reading"}>Read it again</button>
    </div>
  );
}
