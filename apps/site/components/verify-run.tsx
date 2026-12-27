"use client";

import { useEffect, useRef, useState } from "react";
import { patientGet, verifyReport, type Check, type Progress } from "@/lib/verify";

const fetchText = async (path: string, signal: AbortSignal) => {
  const res = await fetch(path, { signal, cache: "no-store" });
  if (!res.ok) throw new Error();
  return res.text();
};

/** The button that checks the newest full run again, in this browser. `folder` is its path without the ending. */
export function VerifyRun({ folder, children }: { folder: string; children?: React.ReactNode }) {
  const [checks, setChecks] = useState<Check[]>([]);
  const [progress, setProgress] = useState<Progress | null>(null);
  const [verdict, setVerdict] = useState("");
  const abort = useRef<AbortController | null>(null);
  useEffect(() => () => abort.current?.abort(), []);
  const busy = progress !== null && !verdict;

  async function run() {
    const { signal } = (abort.current = new AbortController());
    setChecks([]);
    setVerdict("");
    setProgress({ doing: "Loading the report", done: 0, total: 0 });
    try {
      const [report, manifest, sums] = await Promise.all([`${folder}.json`, `${folder}.manifest.json`, "SHA256SUMS"].map((name) => fetchText(`/raw/${name}`, signal))) as [string, string, string];
      const result = await verifyReport({
        files: { reportName: `${folder}.json`, report, manifestName: `${folder}.manifest.json`, manifest, sums },
        get: patientGet({ signal }), onCheck: (c) => !signal.aborted && setChecks((old) => [...old, c]), onProgress: (p) => !signal.aborted && setProgress(p),
      });
      if (!signal.aborted) setVerdict(result.verdict);
    } catch {
      if (signal.aborted) return;
      setChecks((old) => [...old, { label: "Loading the report from this site", problems: ["it did not load. Try again"] }]);
      setVerdict("VERIFY FAILED");
    }
  }

  return (
    <div>
      <div className="actions"><button type="button" className="button primary" onClick={run} disabled={busy}>{busy ? "Checking…" : "Re-check the full run now"}</button>{children}</div>
      <div role="status">{verdict ? <p className={verdict === "VERIFY OK" ? "stamp ok" : "stamp wrong"}>{verdict}</p> : busy && <p className="stamp">Checking…</p>}</div>
      {busy && progress && (
        <div>
          <progress aria-label="Transactions found on Horizon" max={progress.total || 1} value={progress.total ? progress.done : undefined} />
          <p className="small">{progress.doing}{progress.total > 0 && `: ${progress.done.toLocaleString("en-US")} of ${progress.total.toLocaleString("en-US")} found`}</p>
        </div>
      )}
      {checks.length > 0 && (
        <ul className="checks">
          {checks.map((c) => (
            <li key={c.label}><strong className={c.problems.length ? "wrong" : "ok"}>{c.problems.length ? "Failed" : "OK"}</strong> {c.label}
              {c.problems.slice(0, 5).map((p) => <div key={p} className="small">{p}</div>)}
              {c.problems.length > 5 && <div className="small">and {c.problems.length - 5} more</div>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
