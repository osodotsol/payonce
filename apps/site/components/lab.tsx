"use client";

import { useEffect, useRef, useState } from "react";
import type { Answer } from "@/lib/lab/handle";
import type { Replay } from "@/lib/lab/replay";
import type { Counted, LabEvent, LabSender } from "@/lib/lab/run";
import { Address, Badge, Columns, ColumnsKey, TxLink } from "@/components/marks";
import { contractUrl, accountUrl } from "@/lib/links";
import { runUrl } from "@/lib/links";
import { labSteps, type LabRow } from "@/lib/lab/steps";
import { readLines } from "@/lib/lines";

type Start = Extract<LabEvent, { type: "start" }>;
type Count = Extract<LabEvent, { type: "count" }>;
type Row = LabRow;
interface Live { start: Start | null; rows: Row[]; notes: string[]; count: Count | null }
const EMPTY: Live = { start: null, rows: [], notes: [], count: null };
/** What the naive sender believes. PayOnce's states are shown under their own names. */
const BELIEFS: Record<string, string> = { PAYING: "paying…", PAID: "says: paid", GAVE_UP: "says: not paid", FAILED: "says: failed", UNKNOWN: "says: unknown" };

const Hashes = ({ hashes }: { hashes: string[] }) => (
  <td className={hashes.length !== 1 ? "wrong" : ""}><strong>{hashes.length}×</strong> {hashes.map((h) => <TxLink key={h} hash={h} />)}</td>
);

/** The same table for a live count and for a recorded one. Only the label says which it is. */
function CountTable({ caption, payonceName, senders, recipients }: { caption: string; payonceName: string; senders: Record<LabSender, Counted>; recipients: { recipient: string; naive: string[]; payonce: string[] }[] }) {
  const table = (
    <div className="scroll" role="region" aria-label={caption} tabIndex={0}>
      <table>
        <caption>{caption}</caption>
        <thead><tr><th scope="col">Recipient</th><th scope="col">Naive sender</th><th scope="col">{payonceName}</th></tr></thead>
        <tbody>{recipients.map((r) => <tr key={r.recipient}><th scope="row"><Address value={r.recipient} /></th><Hashes hashes={r.naive} /><Hashes hashes={r.payonce} /></tr>)}</tbody>
      </table>
    </div>
  );
  const timesPaid = (s: LabSender) => recipients.map((r) => r[s].length);
  const tallest = Math.max(1, ...timesPaid("naive"), ...timesPaid("payonce"));
  return (
    <>
      <div className="grids">
        {(["naive", "payonce"] as const).map((s) => (
          <div key={s} className="tally"><strong className={senders[s].paidOnce === senders[s].expected ? "right" : "wrong"}>{senders[s].paidOnce} of {senders[s].expected} paid exactly once</strong><br />{s === "naive" ? "Naive sender" : payonceName}: {senders[s].paidMoreThanOnce} paid more than once, {senders[s].missing} not paid<Columns who={s === "naive" ? "Naive sender" : payonceName} times={timesPaid(s)} tallest={tallest} /></div>
        ))}
      </div>
      <p>One column is one person. <ColumnsKey missing={[...timesPaid("naive"), ...timesPaid("payonce")].includes(0)} /></p>
      {recipients.length > 20 ? <details><summary>All {recipients.length} recipients, with every transaction</summary>{table}</details> : table}
    </>
  );
}

export function Recorded({ replay }: { replay: Replay }) {
  const date = `${replay.startedAt.slice(0, 16).replace("T", " ")} UTC`;
  return (
    <div className="recorded">
      <p><Badge /> {replay.scenario}: {replay.title}. Testnet run of {date}, not made for you now. <a href={runUrl(replay.report, replay.scenario)}>The full record</a>.</p>
      <CountTable caption={`Recorded on ${date}, counted from Horizon`} payonceName={replay.payonceName} senders={{ naive: replay.naive, payonce: replay.payonce }} recipients={replay.recipients} />
    </div>
  );
}

export function Lab({ replay }: { replay: Replay }) {
  const [phase, setPhase] = useState<"idle" | "running" | "counted" | "recorded">("idle");
  const [message, setMessage] = useState("");
  const [live, setLive] = useState<Live>(EMPTY);
  const [limits, setLimits] = useState<{ live: boolean; limits: { runsPerIpPerHour: number; paymentsPerDay: number; xlmPerDay: number } } | null>(null);
  const abort = useRef<AbortController | null>(null);

  useEffect(() => {
    fetch("/api/lab/").then((r) => (r.ok ? r.json() : null)).then(setLimits).catch(() => setLimits(null));
    return () => abort.current?.abort();
  }, []);

  const showRecorded = (why: string) => { setMessage(why); setPhase("recorded"); };

  function take(event: Answer) {
    if (event.type === "replay" || event.type === "stopped") return showRecorded(event.message);
    if (event.type === "end") return;
    if (event.type === "count") {
      setPhase("counted");
      const { naive, payonce } = event.senders;
      setMessage(`Counted. Naive sender: ${naive.paidMoreThanOnce} of ${naive.expected} paid more than once. PayOnce: ${payonce.paidOnce} of ${payonce.expected} paid exactly once.`);
    }
    setLive((old) => {
      switch (event.type) {
        case "start": return { ...old, start: event, rows: event.recipients.map(() => ({ naive: "waiting", payonce: "waiting", sent: { naive: 0, payonce: 0 }, lost: { naive: 0, payonce: 0 } })) };
        case "note": return { ...old, notes: [...old.notes, event.text] };
        case "count": return { ...old, count: event };
        case "state": return { ...old, rows: old.rows.map((r, i) => (i === event.index ? { ...r, [event.sender]: event.state } : r)) };
        case "send": return { ...old, rows: old.rows.map((r, i) => (i === event.index ? { ...r, sent: { ...r.sent, [event.sender]: r.sent[event.sender] + 1 }, lost: { ...r.lost, [event.sender]: r.lost[event.sender] + Number(event.replyLost) } } : r)) };
      }
    });
  }

  async function run() {
    setLive(EMPTY);
    setPhase("running");
    setMessage("Live run on testnet. It takes a minute or two.");
    abort.current = new AbortController();
    let last = "";
    try {
      const res = await fetch("/api/lab/run/", { method: "POST", headers: { "x-payonce-lab": "1" }, signal: abort.current.signal });
      if (!res.ok || !res.body) throw new Error();
      await readLines(res.body, (line) => {
        const event = JSON.parse(line) as Answer;
        last = event.type;
        take(event);
      });
    } catch {
      if (abort.current.signal.aborted) return;
    }
    if (!["end", "replay", "stopped"].includes(last)) showRecorded("The connection to the live run was lost before the end, so it proves nothing either way. Here is a recorded run.");
  }

  const cell = (r: Row, s: LabSender) => (
    <td>{s === "naive" ? (BELIEFS[r.naive] ?? r.naive) : r.payonce === "waiting" ? "waiting" : <code>{r.payonce}</code>}{r.sent[s] > 0 && <span className="quiet"> sent {r.sent[s]}×{r.lost[s] > 0 && `, ${r.lost[s]} ${r.lost[s] === 1 ? "reply" : "replies"} lost`}</span>}</td>
  );
  const { start, count } = live;
  return (
    <div className="box">
      {limits?.live !== false && <p><button className="button primary big" onClick={run} disabled={phase === "running"}>{phase === "running" ? "Running…" : phase === "idle" ? "Start a live run" : "Start another live run"}</button></p>}
      {limits?.live === false && phase === "idle" && <p><strong>Live runs are switched off on this server.</strong> Here is a recorded run.</p>}
      {limits?.live && <p className="quiet">Limits: {limits.limits.runsPerIpPerHour} runs an hour for each visitor; {limits.limits.paymentsPerDay} payments and {limits.limits.xlmPerDay} test XLM a day for everybody together. One run at a time.</p>}
      <div role="status">{message && <p><strong>{message}</strong></p>}</div>

      {(phase === "running" || phase === "counted") && (
        <ol className="progress" aria-label="What is happening now">
          {labSteps({ started: start !== null, notes: live.notes, rows: live.rows, counted: count !== null }).map((s) => <li key={s.name} className={s.state} aria-current={s.state === "now" ? "step" : undefined}><strong>{s.name}</strong>{s.detail || <span className="hidden">{s.state}</span>}</li>)}
        </ol>
      )}

      {phase !== "idle" && start && (
        <div className="live">
          <p><Badge live /> {phase === "recorded" ? "What was seen of your run before it stopped. It was not counted." : "Made for you now, on testnet."} Each sender pays {start.amount} XLM to the same {start.recipients.length} accounts. About {start.lostReplies}% of the replies to a send are thrown away on purpose, by the same rule for both.</p>
          {live.notes.map((n) => <p key={n}>{n}</p>)}
          <div className="scroll" role="region" aria-label="What the senders report" tabIndex={0}>
            <table>
              <caption>What each sender reports while it pays. It is not the count.</caption>
              <thead><tr><th scope="col">Recipient</th><th scope="col">Naive sender</th><th scope="col">PayOnce, receipt mode</th></tr></thead>
              <tbody>{live.rows.map((r, i) => <tr key={start.recipients[i]}><th scope="row"><Address value={start.recipients[i]!} /></th>{cell(r, "naive")}{cell(r, "payonce")}</tr>)}</tbody>
            </table>
          </div>
          <p className="quiet">PayOnce sends the same signed transaction again until it sees it on the ledger; that can only pay once. The naive sender makes a new one each time.</p>
          {phase === "running" && <p>When both are done, the payments are counted on Horizon, Stellar&apos;s public ledger server.</p>}
          {count && phase !== "recorded" && (
            <>
              <h3>What the ledger shows</h3>
              {count.outOfTime && <p><strong>The time for one run was up before every payment was finished.</strong> A payment that is not finished is not lost or paid twice, but this page cannot finish it.</p>}
              <CountTable caption={`Live, counted from Horizon at ledger ${count.ledger}`} payonceName="PayOnce, receipt mode" senders={count.senders} recipients={count.recipients} />
              {count.senders.naive.paidMoreThanOnce === 0 && <p>This time the naive sender paid nobody twice. It depends on which replies are lost, and when.</p>}
              {count.failed.length > 0 && <p>Transactions that reached the ledger, failed and moved no money: {count.failed.map((f) => <span key={f.hash}><TxLink hash={f.hash} />({f.sender === "naive" ? "naive" : "PayOnce"}) </span>)}</p>}
              <p className="quiet">Payers: <a href={accountUrl(start.payers.naive)}>naive sender</a>, <a href={accountUrl(start.payers.payonce)}>PayOnce</a>. <a href={contractUrl(start.receiptContract)}>Receipt contract</a>. Started {start.startedAt.slice(0, 19).replace("T", " ")} UTC.</p>
            </>
          )}
        </div>
      )}

      {(phase === "recorded" || (phase === "idle" && limits?.live === false)) && <Recorded replay={replay} />}
    </div>
  );
}
