"use client";

import { useEffect, useRef, useState } from "react";
import type { Answer } from "@/lib/lab/handle";
import type { Replay } from "@/lib/lab/replay";
import type { Counted, LabEvent, LabSender } from "@/lib/lab/run";
import { Address, Badge, Columns, ColumnsKey, TxLink } from "@/components/marks";
import { accountUrl, contractUrl } from "@/lib/links";
import { labSteps, type LabRow } from "@/lib/lab/steps";
import { readLines } from "@/lib/lines";

type Start = Extract<LabEvent, { type: "start" }>;
type Count = Extract<LabEvent, { type: "count" }>;
type Row = LabRow;
interface Live { start: Start | null; rows: Row[]; notes: string[]; count: Count | null }
const EMPTY: Live = { start: null, rows: [], notes: [], count: null };
const WITHOUT = "Without PayOnce";
const WITH = "With PayOnce";
/** What the simple app believes, and PayOnce's states, in plain words. */
const BELIEFS: Record<string, string> = { PAYING: "paying…", PAID: "says: paid", GAVE_UP: "says: not paid", FAILED: "says: failed", UNKNOWN: "says: unknown" };

const STATES: Record<string, string> = { INTENT_SAVED: "saved", SIGNED: "signed", SENT: "sent, asking Stellar…", PROVEN_DEAD: "expired, making a new one", CONFIRMED: "paid", NEEDS_ATTENTION: "stopped, needs a person" };

const Hashes = ({ hashes }: { hashes: string[] }) => (
  <td className={hashes.length !== 1 ? "wrong" : ""}><strong>{hashes.length}×</strong> {hashes.map((h) => <TxLink key={h} hash={h} />)}</td>
);

/** The same table for a live count and for a recorded one. Only the label says which it is. */
function CountTable({ caption, senders, recipients }: { caption: string; senders: Record<LabSender, Counted>; recipients: { recipient: string; naive: string[]; payonce: string[] }[] }) {
  const table = (
    <div className="scroll" role="region" aria-label={caption} tabIndex={0}>
      <table>
        <caption>{caption}</caption>
        <thead><tr><th scope="col">Person</th><th scope="col">{WITHOUT}</th><th scope="col">{WITH}</th></tr></thead>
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
          <div key={s} className="tally"><strong className={senders[s].paidOnce === senders[s].expected ? "right" : "wrong"}>{senders[s].paidOnce} of {senders[s].expected} paid exactly once</strong><br />{s === "naive" ? WITHOUT : WITH}: {senders[s].paidMoreThanOnce} paid more than once, {senders[s].missing} not paid<Columns who={s === "naive" ? WITHOUT : WITH} times={timesPaid(s)} tallest={tallest} /></div>
        ))}
      </div>
      <p>One column is one person. <ColumnsKey missing={[...timesPaid("naive"), ...timesPaid("payonce")].includes(0)} /></p>
      {recipients.length > 20 ? <details><summary>All {recipients.length} people, with every payment</summary>{table}</details> : table}
    </>
  );
}

export function Recorded({ replay }: { replay: Replay }) {
  return (
    <div className="recorded">
      <p><Badge /> An earlier run on Stellar testnet, not made for you now.</p>
      <CountTable caption="What Stellar shows" senders={{ naive: replay.naive, payonce: replay.payonce }} recipients={replay.recipients} />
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
      setMessage(`Done. Without PayOnce: ${naive.paidMoreThanOnce} of ${naive.expected} people paid more than once. With PayOnce: ${payonce.paidOnce} of ${payonce.expected} paid exactly once.`);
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
    setMessage("Your run has started. It takes a minute or two.");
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
    if (!["end", "replay", "stopped"].includes(last)) showRecorded("The connection to the live run was lost before the end, so we cannot say how it went. Here is a recorded run.");
  }

  const cell = (r: Row, s: LabSender) => (
    <td>{s === "naive" ? (BELIEFS[r.naive] ?? r.naive) : (STATES[r.payonce] ?? r.payonce)}{r.sent[s] > 0 && <span className="quiet"> sent {r.sent[s]}×{r.lost[s] > 0 && `, ${r.lost[s]} ${r.lost[s] === 1 ? "reply" : "replies"} lost`}</span>}</td>
  );
  const { start, count } = live;
  const off = limits?.live === false;
  return (
    <div className="box">
      <p className="small">Demo runs on Stellar testnet. No real money.</p>
      {/* The server says later whether live runs are on. Both answers have the same height, so nothing moves. */}
      <p>{off ? <button className="button primary big" onClick={() => showRecorded("Here is a recorded run.")}>See a recorded run</button> : <button className="button primary big" onClick={run} disabled={phase === "running"}>{phase === "running" ? "Running…" : phase === "idle" ? "Start a live run" : "Start another live run"}</button>}</p>
      <p className="quiet twolines">{off ? "Live runs are switched off on this server." : `You can start ${limits?.live ? limits.limits.runsPerIpPerHour : "a few"} runs an hour. Only one runs at a time.`}</p>
      <div role="status">{message && <p><strong>{message}</strong></p>}</div>

      {(phase === "running" || phase === "counted") && (
        <ol className="progress" aria-label="What is happening now">
          {labSteps({ started: start !== null, notes: live.notes, rows: live.rows, counted: count !== null }).map((s) => <li key={s.name} className={s.state} aria-current={s.state === "now" ? "step" : undefined}><strong>{s.name}</strong>{s.detail || <span className="hidden">{s.state}</span>}</li>)}
        </ol>
      )}

      {phase !== "idle" && start && (
        <div className="live">
          <p><Badge live /> {phase === "recorded" ? "What we saw of your run before it stopped." : "Made for you now."} Each app pays {start.amount} test XLM to the same {start.recipients.length} people. We throw away about {start.lostReplies}% of the network's replies on purpose, by the same rule for both.</p>
          {live.notes.map((n) => <p key={n}>{n}</p>)}
          <div className="scroll" role="region" aria-label="What each app reports" tabIndex={0}>
            <table>
              <caption>What each app believes while it pays. Stellar decides at the end.</caption>
              <thead><tr><th scope="col">Person</th><th scope="col">{WITHOUT}</th><th scope="col">{WITH}</th></tr></thead>
              <tbody>{live.rows.map((r, i) => <tr key={start.recipients[i]}><th scope="row"><Address value={start.recipients[i]!} /></th>{cell(r, "naive")}{cell(r, "payonce")}</tr>)}</tbody>
            </table>
          </div>
          <p className="quiet">PayOnce sends the same signed payment again until it sees it on Stellar, and that can only pay once. The other app makes a new payment each time.</p>
          {phase === "running" && <p>When both are done, we count the payments on Stellar.</p>}
          {count && phase !== "recorded" && (
            <>
              <h3>What Stellar shows</h3>
              {count.outOfTime && <p><strong>The time for one run was up before every payment was finished.</strong> A payment that is not finished is not lost or paid twice, but this page cannot finish it.</p>}
              <CountTable caption="Counted on Stellar just now" senders={count.senders} recipients={count.recipients} />
              {count.senders.naive.paidMoreThanOnce === 0 && <p>This time nobody was paid twice without PayOnce either. It depends on which replies are lost, and when.</p>}
              {count.failed.length > 0 && <p>Payments that Stellar refused, so no money moved: {count.failed.map((f) => <span key={f.hash}><TxLink hash={f.hash} />({f.sender === "naive" ? "without PayOnce" : "with PayOnce"}) </span>)}</p>}
              <p className="quiet">See it on Stellar: <a href={accountUrl(start.payers.naive)}>the account without PayOnce</a>, <a href={accountUrl(start.payers.payonce)}>the account with PayOnce</a>, <a href={contractUrl(start.receiptContract)}>the PayOnce contract</a>.</p>
            </>
          )}
        </div>
      )}

      {phase === "recorded" && <Recorded replay={replay} />}
    </div>
  );
}
