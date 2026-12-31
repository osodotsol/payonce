// The recorded run that stands in for a live one. Read from evidence/ at build time, in the same shape as the
// count of a live run, so that the page shows both in the same table and only the label differs.

import { countRun, recipientRows, type Report, type Run } from "../evidence";
import type { Counted } from "./run";

export interface Replay {
  naive: Counted; payonce: Counted; crashes: number;
  recipients: { recipient: string; naive: string[]; payonce: string[] }[];
}

const counted = (run: Run): Counted => {
  const { payments, once, more, extra, missing } = countRun(run);
  return { expected: payments, paidOnce: once, paidMoreThanOnce: more, extraPayments: extra, missing };
};

/** One recorded scenario: the naive sender next to PayOnce in receipt mode, which is what the Lab runs live. */
export function replayOf(report: Report, scenarioId: string): Replay {
  const scenario = report.data.scenarios.find((s) => s.id === scenarioId);
  const naive = scenario?.runs.find((r) => r.sender === "naive");
  const payonce = scenario?.runs.find((r) => r.sender === "receipt");
  if (!scenario || !naive || !payonce) throw new Error(`${report.id} has no ${scenarioId} with a naive sender and receipt mode`);
  return {
    naive: counted(naive), payonce: counted(payonce), crashes: payonce.crashes,
    recipients: recipientRows(scenario)
      .map(({ recipient, paid }) => ({ recipient, naive: (paid.naive ?? []).map((t) => t.hash), payonce: (paid.receipt ?? []).map((t) => t.hash) })),
  };
}
