// How often each payment of a run landed, from its transactions alone. Safe for the browser: the build and the
// check in the visitor's browser (lib/verify.ts) count with the same few lines.

import type { Run, Transaction } from "./evidence";

export const landed = (t: Pick<Transaction, "outcome">) => t.outcome.startsWith("paid");

export function tally(run: Pick<Run, "payments" | "transactions">) {
  const perPayment = new Map<string, number>();
  for (const t of run.transactions.filter(landed)) perPayment.set(String(t.payment), (perPayment.get(String(t.payment)) ?? 0) + 1);
  const times = [...perPayment.values()];
  return {
    once: times.filter((n) => n === 1).length,
    more: times.filter((n) => n > 1).length,
    extra: times.reduce((sum, n) => sum + n - 1, 0),
    missing: run.payments - perPayment.size,
    failed: run.transactions.filter((t) => !landed(t)).length,
  };
}

/** Whether the counts a report states are the counts its transactions give. */
export function fits(counted: ReturnType<typeof tally>, said: Run["audit"]) {
  return counted.once === said.paidOnce && counted.more === said.paidMoreThanOnce && counted.extra === said.extraPayments && counted.missing === said.missing && counted.failed === said.failedTransactions;
}
