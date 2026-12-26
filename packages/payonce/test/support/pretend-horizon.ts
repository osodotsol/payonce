// A small Horizon with a given history: the network's name, and an account's operations, newest or oldest first.

import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { Networks } from "@stellar/stellar-sdk";

export type Operation = Record<string, unknown> & { paging_token: string };

export interface PaymentFixture { to: string; at: string; amount?: string; asset?: string; memo?: string; hash?: string; ok?: boolean; over?: Record<string, unknown> }

let made = 0;
/** One classic payment as Horizon lists it, with its transaction joined. */
export function paymentRecord(from: string, p: PaymentFixture): Operation {
  const n = ++made;
  const hash = p.hash ?? n.toString(16).padStart(64, "0");
  const [code, issuer] = (p.asset ?? "native").split(":");
  return {
    id: String(n), paging_token: String(n), type: "payment", transaction_hash: hash, transaction_successful: p.ok ?? true, source_account: from, created_at: p.at,
    transaction: { ledger: 1000 + n, fee_charged: "100", memo_type: p.memo === undefined ? "none" : "text", ...(p.memo !== undefined && { memo: p.memo }) },
    from, to: p.to, amount: p.amount ?? "100.0000000", ...(issuer ? { asset_type: "credit_alphanum4", asset_code: code, asset_issuer: issuer } : { asset_type: "native" }),
    ...p.over,
  };
}

export async function startPretendHorizon(history: Map<string, Operation[]>, passphrase: string = Networks.TESTNET) {
  const asked: string[] = [];
  const server = createServer((req, res) => {
    asked.push(`${req.method} ${req.url}`);
    const url = new URL(req.url as string, "http://localhost");
    const [, , account] = url.pathname.split("/");
    const answer = (status: number, body: unknown) => res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(body));
    if (!account) return answer(200, { network_passphrase: passphrase });
    const all = history.get(account);
    if (!all) return answer(404, {});
    const newestFirst = url.searchParams.get("order") === "desc";
    const list = newestFirst ? [...all].reverse() : all;
    const cursor = url.searchParams.get("cursor");
    const start = cursor ? list.findIndex((o) => o.paging_token === cursor) + 1 : 0;
    return answer(200, { _embedded: { records: list.slice(start, start + Number(url.searchParams.get("limit") ?? 10)) } });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    asked,
    stop: () => {
      server.closeAllConnections();
      return new Promise((r) => server.close(r));
    },
  };
}
