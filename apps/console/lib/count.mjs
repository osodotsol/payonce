// Was anybody on the list paid twice? Asks Stellar's public history, not this app's own records.

import { toUnits } from "payonce";
import { checkAccount } from "payonce/check-account";

const same = (d, row) => d.recipient === row.address && d.asset === row.asset && toUnits(d.amount) === toUnits(row.amount);

/**
 * The ids of the rows whose recipient got the same amount once more than this app knows of.
 * @param {{ payer: string, horizonUrl?: string, rows: { id: string, address: string, asset: string, amount: string, txHash: string | null }[], since: number, atLeast: number, known: Set<string>, tries?: number, pauseMs?: number }} o
 *   `known` holds every transaction of ours that landed, `atLeast` how many payments the history must show to be up to date.
 */
export async function paidTwice({ payer, horizonUrl, rows, since, atLeast, known, tries = 30, pauseMs = 2000 }) {
  const ours = new Set([...known, ...rows.flatMap((r) => r.txHash ?? [])]);
  for (let i = 0; i < tries; i++) {
    // Ten minutes earlier, because this machine's clock is not Stellar's.
    const found = await checkAccount(payer, { network: "testnet", horizonUrl, from: new Date(since - 600_000).toISOString(), tries: 3 });
    if (!found.complete) throw new Error("the account has too many payments to read");
    if (found.payments >= atLeast) {
      return found.possibleDuplicates.flatMap((d) => {
        const mine = rows.filter((r) => same(d, r));
        // A row that another server paid has no transaction here, so one unknown payment belongs to it.
        const others = d.payments.filter((p) => !ours.has(p.hash)).length - mine.filter((r) => !r.txHash).length;
        return others > 0 ? mine.map((r) => r.id) : [];
      });
    }
    await new Promise((r) => setTimeout(r, pauseMs));
  }
  throw new Error("the public history does not show the newest payments yet");
}
