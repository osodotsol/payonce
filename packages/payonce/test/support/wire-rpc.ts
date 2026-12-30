// FakeRpc's ledger behind a real HTTP server that speaks the RPC server's JSON and XDR, so that the
// SDK, RpcClient, the fault proxy and separate processes can all be used without a network. The same
// server answers what the ledger audit asks Horizon, and stands in for Friendbot.

import { readFileSync, readdirSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { Asset, Networks, SorobanDataBuilder, StrKey, TransactionBuilder, nativeToScVal, scValToNative, xdr, type Transaction } from "@stellar/stellar-sdk";
import { txHashHex } from "../../src/stellar.js";
import { FakeRpc } from "./fake-rpc.js";

export const FEE = 100n;

/** Real testnet replies, recorded by the M2a smoke run, for the parts no test looks into. */
const recorded = (() => {
  const dir = new URL("../../../../evidence/live/", import.meta.url);
  const file = readdirSync(dir).find((f) => f.startsWith("smoke-classic-")) as string;
  const calls = JSON.parse(readFileSync(new URL(file, dir), "utf8")).rpcCalls as { method: string; response: { result: Record<string, unknown> } }[];
  const result = (method: string, status?: string) =>
    calls.find((c) => c.method === method && (!status || c.response.result.status === status))?.response.result as Record<string, unknown>;
  return {
    ledger: result("getLatestLedger"),
    account: (result("getLedgerEntries").entries as { xdr: string }[])[0]?.xdr as string,
    landed: result("getTransaction", "SUCCESS"),
  };
})();

/** A TransactionResult: the fee as 64 bits, then 32-bit values. */
function resultXdr(...values: number[]): string {
  const b = Buffer.alloc(8 + 4 * values.length);
  b.writeBigInt64BE(FEE, 0);
  values.forEach((v, i) => b.writeInt32BE(v, 8 + 4 * i));
  return b.toString("base64");
}
const SUCCESS = resultXdr(0, 1, 0, 1, 0, 0); // one payment that succeeded
const TRAPPED = resultXdr(-1, 1, 0, 24, -2, 0); // one contract call that failed
const REFUSED: Record<string, string> = { txTooLate: resultXdr(-3, 0), txBadSeq: resultXdr(-5, 0) };

function accountXdr(account: string, sequence: string): string {
  const b = Buffer.from(recorded.account, "base64");
  Buffer.from(StrKey.decodeEd25519PublicKey(account)).copy(b, 8);
  b.writeBigInt64BE(BigInt(sequence), 48);
  return b.toString("base64");
}

export async function startWireRpc(fake: FakeRpc, ledgerMs: number) {
  const sent = new Map<string, Transaction>();
  let friendbotRequests = 0;
  /** Issued assets by their token contract, known from the trustlines. */
  const issued = new Map<string, Asset>();
  const assetFields = (a?: Asset) => (!a || a.isNative() ? { asset_type: "native" } : { asset_type: "credit_alphanum4", asset_code: a.getCode(), asset_issuer: a.getIssuer() });
  const range = () => ({ latestLedger: fake.ledger, latestLedgerCloseTime: "0", oldestLedgerCloseTime: "0" });

  const methods: Record<string, (params: { keys: string[]; transaction: string; hash: string }) => Promise<unknown>> = {
    getNetwork: async () => ({ passphrase: Networks.TESTNET, protocolVersion: 30 }),
    getLatestLedger: async () => ({ ...recorded.ledger, sequence: fake.ledger }),
    getLedgerEntries: async ({ keys }) => {
      // An account's ledger key: two 32-bit types, then its 32-byte public key.
      const account = StrKey.encodeEd25519PublicKey(Buffer.from(keys[0] as string, "base64").subarray(8, 40));
      return { latestLedger: fake.ledger, entries: [{ key: keys[0], xdr: accountXdr(account, await fake.accountSequence(account)), lastModifiedLedgerSeq: 1 }] };
    },
    simulateTransaction: async ({ transaction }) => {
      const tx = TransactionBuilder.fromXdr(transaction, Networks.TESTNET) as Transaction;
      const { args } = (tx.operations[0] as unknown as { func: { value: { args?: xdr.ScVal[] } } }).func.value;
      const base = { id: "1", latestLedger: fake.ledger, minResourceFee: "5000", transactionData: new SorobanDataBuilder().setResourceFee(5000).build().toXdr("base64") };
      if (!args) return { ...base, results: [{ auth: [], xdr: xdr.ScVal.scvVoid().toXdr("base64") }] }; // not a call: a contract is created
      if (args.length !== 2) {
        const sim = await fake.simulate(tx);
        return "error" in sim ? { id: "1", latestLedger: fake.ledger, error: sim.error } : { ...base, results: [{ auth: [], xdr: xdr.ScVal.scvVoid().toXdr("base64") }] };
      }
      const receipt = await fake.readReceipt(scValToNative(args[0] as xdr.ScVal), scValToNative(args[1] as xdr.ScVal));
      const value = receipt
        ? nativeToScVal(
            { ...receipt, amount: BigInt(receipt.amount) },
            { type: { token: ["symbol", "address"], to: ["symbol", "address"], amount: ["symbol", "i128"], ledger: ["symbol", "u32"] } },
          )
        : xdr.ScVal.scvVoid();
      return { ...base, results: [{ auth: [], xdr: value.toXdr("base64") }] };
    },
    sendTransaction: async ({ transaction }) => {
      const tx = TransactionBuilder.fromXdr(transaction, Networks.TESTNET) as Transaction;
      const hash = txHashHex(tx);
      sent.set(hash, tx);
      for (const op of tx.operations as unknown as { type: string; line: Asset }[]) if (op.type === "changeTrust") issued.set(op.line.contractId(Networks.TESTNET), op.line);
      const reply = await fake.send(transaction);
      return { status: reply.status, hash, ...range(), ...(reply.resultCode && { errorResultXdr: REFUSED[reply.resultCode] }) };
    },
    getTransaction: async ({ hash }) => {
      const seen = await fake.getTx(hash);
      const base = { ...range(), latestLedger: seen.latestLedger, oldestLedger: seen.oldestLedger, status: seen.status, txHash: hash };
      if (seen.status === "NOT_FOUND") return base;
      return { ...recorded.landed, ...base, ledger: seen.ledger, resultXdr: seen.status === "SUCCESS" ? SUCCESS : TRAPPED };
    },
  };

  /** Horizon's records of an account's operations, in the shape recorded in evidence/horizon-operations-m2b.json. */
  const horizonOperations = (account: string) =>
    fake.history().flatMap((t, i) => {
      const tx = sent.get(t.hash) as Transaction;
      if (tx.source !== account) return [];
      const ok = t.status === "SUCCESS";
      return tx.operations.map((o, n) => {
        const op = o as unknown as { type: string; source?: string; asset: Asset; line: Asset; destination: string; amount: string; startingBalance: string; func: { value: { args?: xdr.ScVal[]; contractAddress: xdr.ScAddress; functionName: string | Uint8Array } } };
        const base = {
          paging_token: String((i + 1) * 1000 + n), transaction_hash: t.hash, transaction_successful: ok, source_account: op.source ?? account, created_at: new Date().toISOString(),
          transaction: { ledger: t.ledger, fee_charged: String(FEE) },
        };
        if (op.type === "createAccount") return { ...base, type: "create_account", funder: account, account: op.destination, starting_balance: op.startingBalance };
        if (op.type === "changeTrust") return { ...base, type: "change_trust", ...assetFields(op.line), trustor: op.source ?? account };
        if (op.type === "payment") return { ...base, type: "payment", ...assetFields(op.asset), from: op.source ?? account, to: op.destination, amount: op.amount };
        const { args } = op.func.value;
        if (!args) return { ...base, type: "invoke_host_function", asset_balance_changes: null, parameters: null };
        const digits = String(scValToNative(args[3] as xdr.ScVal)).padStart(8, "0");
        const change = { type: "transfer", ...assetFields(issued.get(scValToNative(args[1] as xdr.ScVal))), from: account, to: scValToNative(args[2] as xdr.ScVal), amount: `${digits.slice(0, -7)}.${digits.slice(-7)}` };
        const call = [xdr.ScVal.scvAddress(op.func.value.contractAddress), xdr.ScVal.scvSymbol(op.func.value.functionName as string)];
        return { ...base, type: "invoke_host_function", asset_balance_changes: ok ? [change] : null, parameters: [...call, ...args].map((a) => ({ value: a.toXdr("base64") })) };
      });
    });

  /** What an account holds of each issued asset, added up from the payments that landed. */
  function issuedBalances(account: string) {
    const sources = new Set([...sent.values()].map((tx) => tx.source));
    type Move = { type: string; from: string; to: string; amount: string; asset_code?: string; asset_issuer?: string };
    const moves = [...sources].flatMap(horizonOperations).filter((o) => o.transaction_successful)
      .flatMap((o) => (o.type === "payment" ? [o] : ((o as { asset_balance_changes?: unknown[] }).asset_balance_changes ?? []))) as Move[];
    return [...issued.values()].map((a) => {
      let held = 0n;
      for (const m of moves.filter((x) => x.asset_code === a.getCode() && x.asset_issuer === a.getIssuer())) {
        const units = BigInt(m.amount.replace(".", ""));
        if (m.to === account) held += units;
        if (m.from === account) held -= units;
      }
      const digits = held.toString().padStart(8, "0");
      return { ...assetFields(a), balance: `${digits.slice(0, -7)}.${digits.slice(-7)}` };
    });
  }

  function get(url: URL): unknown {
    if (url.searchParams.has("addr")) {
      friendbotRequests++;
      return { successful: true }; // Friendbot: here every account has money
    }
    const [, , account, list] = url.pathname.split("/");
    if (!account) return { network_passphrase: Networks.TESTNET, history_latest_ledger: fake.ledger, history_latest_ledger_closed_at: new Date().toISOString() };
    if (list !== "operations") return { id: account, balances: [...issuedBalances(account), { asset_type: "native", balance: "10000.0000000" }] };
    const [cursor, limit] = ["cursor", "limit"].map((n) => Number(url.searchParams.get(n)));
    const all = horizonOperations(account);
    if (url.searchParams.get("order") === "desc") return { _embedded: { records: all.reverse().filter((o) => !cursor || Number(o.paging_token) < cursor).slice(0, limit) } };
    return { _embedded: { records: all.filter((o) => Number(o.paging_token) > (cursor as number)).slice(0, limit) } };
  }

  const server = createServer(async (req, res) => {
    if (req.method === "GET") {
      const answer = get(new URL(req.url as string, "http://localhost"));
      return void res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(answer));
    }
    let body = "";
    for await (const chunk of req) body += chunk;
    const { id, method, params } = JSON.parse(body);
    try {
      const result = await methods[method]?.(params);
      res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ jsonrpc: "2.0", id, result }));
    } catch (e) {
      console.error(`wire-rpc ${method}:`, e); // a bug in this file, not a scripted fault
      res.writeHead(500).end();
    }
  });
  // Longer than any pause of a busy machine. With the default of 5 s a kept connection can close just as it is used again (F-62).
  server.keepAliveTimeout = 120_000;
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const timer = setInterval(() => fake.advance(1), ledgerMs);

  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    /** Friendbot calls, and how the accounts created from the funder were funded. */
    counts: () => {
      const txs = [...sent.values()];
      const createAccountOps = (tx: Transaction) => tx.operations.filter((o) => (o as unknown as { type: string }).type === "createAccount").length;
      return {
        friendbotRequests,
        createAccountOperations: txs.reduce((n, tx) => n + createAccountOps(tx), 0),
        createAccountTransactions: txs.filter((tx) => createAccountOps(tx) > 0).length,
      };
    },
    /** Everything that landed, as Horizon lists operations. */
    operations: () =>
      fake.history().map((t, i) => {
        const op = (sent.get(t.hash) as Transaction).operations[0] as unknown as { type: string; destination: string; amount: string; func: { value: { args: xdr.ScVal[] } } };
        const base = { paging_token: String(i + 1), transaction_hash: t.hash, transaction_successful: t.status === "SUCCESS", transaction: { ledger: t.ledger }, type: "payment", asset_type: "native" };
        if (op.type === "payment") return { ...base, to: op.destination, amount: op.amount };
        const [, , to, amount] = op.func.value.args.map((a) => scValToNative(a));
        const digits = String(amount).padStart(8, "0");
        return {
          ...base,
          type: "invoke_host_function",
          asset_balance_changes: t.status === "SUCCESS" ? [{ type: "transfer", asset_type: "native", to, amount: `${digits.slice(0, -7)}.${digits.slice(-7)}` }] : [],
          parameters: op.func.value.args.map((a) => ({ value: a.toXdr("base64") })),
        };
      }),
    stop: () => {
      clearInterval(timer);
      server.closeAllConnections();
      return new Promise((r) => server.close(r));
    },
  };
}
