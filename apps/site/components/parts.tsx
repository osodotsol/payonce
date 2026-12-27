import type { ReactNode } from "react";
import { Address, TxLink } from "@/components/marks";
import { raw, shortDay, when } from "@/lib/site";
import type { Transaction, scenarioRows } from "@/lib/evidence";
import { SENDER_NAMES } from "@/lib/evidence";
import { number } from "@/lib/site";

export { Address, TxLink };

/** Says what an add-on's live run showed. It is read from evidence/, so it cannot claim more than that. */
export const Proof = ({ of }: { of: { proven: boolean; file: string | null; date: string | null } }) =>
  of.file && of.date
    ? <a href={raw(of.file)}>{of.proven ? "Tested live on testnet: PASS" : "Experimental. Live testnet run: not passed"}, {when(of.date)}</a>
    : <strong>Experimental: tested offline, no live testnet run recorded yet</strong>;

/** The same in a small label. Without a run that passed it says so, in no colour. */
export const Tested = ({ of, href }: { of: { proven: boolean; file: string | null; date: string | null }; href?: string }) =>
  of.proven && of.file && of.date
    ? <a className="tested" href={href ?? raw(of.file)}><span aria-hidden="true">✓ </span>Tested live · {shortDay(of.date)}</a>
    : <span className="small">Experimental: no live run passed yet</span>;

export const Code = ({ children, label }: { children: string; label: string }) => (
  <pre tabIndex={0} aria-label={label}><code>{children}</code></pre>
);

/** A wide table scrolls inside its own box, and the keyboard can reach it. */
export const Scroll = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className="scroll" role="region" aria-label={label} tabIndex={0}>{children}</div>
);

export function ScenarioTable({ rows, caption }: { rows: ReturnType<typeof scenarioRows>; caption: string }) {
  return (
    <Scroll label={caption}>
      <table>
        <caption>{caption}</caption>
        <thead><tr><th scope="col">Sender</th><th scope="col">Payments</th><th scope="col">Paid once</th><th scope="col">Paid more than once</th><th scope="col">Extra payments</th><th scope="col">Missing</th><th scope="col">Failed transactions</th><th scope="col">Seconds</th></tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.sender}>
              <th scope="row">{SENDER_NAMES[r.sender]}{r.sender !== "naive" && !r.protected && <span className="note">not protected here</span>}</th>
              <td>{number(r.payments)}</td><td>{number(r.once)}</td>
              <td className={r.more ? "wrong" : "right"}>{number(r.more)}</td>
              <td>{number(r.extra)}</td><td className={r.missing ? "wrong" : ""}>{number(r.missing)}</td><td>{number(r.failed)}</td><td>{number(r.seconds)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Scroll>
  );
}

export const PaidCell = ({ txs }: { txs: Transaction[] | undefined }) => (
  <td className={txs && txs.length !== 1 ? "wrong" : ""}>
    {txs ? <><strong>{txs.length}×</strong> {txs.map((t) => <TxLink key={t.hash} hash={t.hash} />)}</> : "not run"}
  </td>
);
