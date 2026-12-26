// What a live run is doing now, in five steps, from the events the server has sent so far.

import type { LabSender } from "./run";

export interface LabRow { naive: string; payonce: string; sent: Record<LabSender, number>; lost: Record<LabSender, number> }
export interface LabSoFar { started: boolean; notes: string[]; rows: LabRow[]; counted: boolean }
export interface LabStep { name: string; state: "waiting" | "now" | "done"; detail: string }

/** States in which a sender does nothing more for a payment. */
const NAIVE_ENDS = new Set(["PAID", "GAVE_UP", "FAILED", "UNKNOWN"]);
const PAYONCE_ENDS = new Set(["CONFIRMED", "NEEDS_ATTENTION"]);

export function labSteps({ started, notes, rows, counted }: LabSoFar): LabStep[] {
  const sum = (pick: (r: LabRow) => Record<LabSender, number>) => rows.reduce((n, r) => n + pick(r).naive + pick(r).payonce, 0);
  const sent = sum((r) => r.sent);
  const lost = sum((r) => r.lost);
  const confirmed = rows.filter((r) => r.payonce === "CONFIRMED").length;
  const payonceDone = rows.length > 0 && rows.every((r) => PAYONCE_ENDS.has(r.payonce));
  const allDone = counted || (payonceDone && rows.every((r) => NAIVE_ENDS.has(r.naive)));
  const state = (begun: boolean, ended: boolean): LabStep["state"] => (ended ? "done" : begun ? "now" : "waiting");
  const created = notes.some((n) => n.startsWith("Creating"));
  return [
    { name: "Creating accounts", state: state(true, started), detail: created ? "new recipients" : started ? "not needed, they exist" : "checking" },
    { name: "Sending", state: state(started, allDone), detail: sent ? `${sent} sent` : "" },
    { name: "Reply lost", state: state(lost > 0, allDone), detail: lost ? `${lost} lost` : allDone ? "none this time" : "" },
    { name: "Asking the ledger", state: state(sent > 0, counted || payonceDone), detail: rows.length ? `${confirmed} of ${rows.length} confirmed` : "" },
    { name: "Counting on Horizon", state: state(allDone, counted), detail: "" },
  ];
}
