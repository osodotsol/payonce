import { LiveReceipt } from "@/components/live-receipt";
import { VerifyRun } from "@/components/verify-run";
import { contractUrl, latest, number, receipt, when } from "@/lib/site";

const runs = latest.data.scenarios.flatMap((s) => s.runs);

/** The two buttons, and what the first one does. The same on the landing page and in the app. */
export const Recheck = () => (
  <>
    <VerifyRun folder={`${latest.folder}/${latest.id}`}><a className="button" href={contractUrl(latest.data.receiptContract)}>See the contract</a></VerifyRun>
    <p className="small" style={{ marginTop: "1rem" }}>Checks our newest full run, of {when(latest.data.startedAt)}: {number(runs.length)} sender runs, {number(runs.reduce((n, r) => n + r.transactions.length, 0))} transactions. Your browser asks Horizon directly; it can take up to a minute.</p>
  </>
);
export const Receipt = () => <LiveReceipt proof={receipt} />;
