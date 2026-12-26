// The tools an AI agent gets: payonce_pay, payonce_status and payonce_check_account. A thin layer on payonce/agent,
// which makes the payment key from a run ID and a tool call ID, and counts the spending cap.
//
// What it cannot see: a model that decides to pay again makes a new call with a new ID. That is a new payment, and
// only the cap and the approval stand in its way.

import { AsyncLocalStorage } from "node:async_hooks";
import { createHash, randomBytes } from "node:crypto";
import { StrKey } from "@stellar/stellar-sdk";
import { McpServer, acceptedContent, createRequestStateCodec, inputRequired, inputResponse, type CallToolResult, type InputRequiredResult } from "@modelcontextprotocol/server";
import { InvalidPayment, KeyConflict, type PayOnce, type Store } from "payonce";
import { PaymentRefused, createAgentPayments, type AgentPayment } from "payonce/agent";
import { CheckAccountInput, checkAccount } from "payonce/check-account";
import * as z from "zod/v4";

/** The host puts the ID of the model's tool call here, so that the model does not have to choose one. */
export const CALL_ID_META = "payonce/toolCallId";
/** The most possible duplicates in one answer. The numbers in `summary` always cover all of them. */
const MOST_LISTED = 50;

export interface PayOnceMcpOptions {
  payonce: PayOnce;
  /** The store that `payonce` uses. */
  store: Store;
  /** The agent's run or conversation, from whoever starts the server. The model never sees a way to set it. */
  runId: string;
  /** The most this run may spend, per asset: { native: "5" }. Assets not listed are refused. */
  spendCapPerRun: Record<string, string>;
  /**
   * Decides about each new payment that the cap allows. Only `true` lets it through. Without it, the person at the
   * client is asked; a client that cannot ask gets an error, and nothing is sent.
   */
  approve?: (payment: AgentPayment) => boolean | Promise<boolean>;
  /** Another Horizon server for payonce_check_account on testnet. */
  horizonUrl?: string;
  /** For the operator. Never gets a key, an address or an amount. */
  log?: (line: string) => void;
}

/** Text without anything that is a Stellar secret key, wherever it came from. */
export function withoutSecrets(text: string): string {
  let clean = text;
  // Looks from every S, so that a key inside a longer run of letters is found too.
  for (const [, seed] of text.matchAll(/(?=(S[A-Z2-7]{55}))/g)) if (StrKey.isValidEd25519SecretSeed(seed as string)) clean = clean.replaceAll(seed as string, "[secret key removed]");
  return clean;
}

const answer = (value: unknown): CallToolResult => ({ content: [{ type: "text", text: withoutSecrets(JSON.stringify(value, null, 2)) }] });
const refusal = (text: string): CallToolResult => ({ content: [{ type: "text", text: withoutSecrets(text) }], isError: true });

const callId = z.string().regex(/^[\w.:-]{1,200}$/).optional()
  .describe("ID of this payment decision. Use the same ID when you repeat a call, for example after a timeout. A new ID is a new payment. Not needed if the host sends one.");
const approval = z.object({ approve: z.boolean().meta({ title: "Make this payment" }) });
const fingerprint = (p: AgentPayment) => createHash("sha256").update(JSON.stringify([p.runId, p.toolCallId, p.to, p.asset, p.amount])).digest("hex");

/** Makes servers that share one run. A connection gets one of its own: `serveStdio(create)`. */
export function payOnceMcp({ payonce, store, runId, spendCapPerRun, approve, horizonUrl, log = () => {} }: PayOnceMcpOptions): () => McpServer {
  if (!runId?.trim()) throw new Error("runId must be a text that is not empty");
  if (Object.keys(spendCapPerRun ?? {}).length === 0) throw new Error("spendCapPerRun is required: say how much this run may spend, for example { native: \"5\" }");
  /** What is known about the call that is being decided on. */
  const current = new AsyncLocalStorage<{ approved: boolean; ask: AgentPayment | null }>();
  const agent = createAgentPayments({
    payonce, store, spendCapPerRun,
    // Called only for a new, valid payment within the cap for one payment.
    approve: async (payment) => {
      if (approve) return (await approve(payment)) === true;
      const call = current.getStore();
      if (call?.approved) return true;
      if (call) call.ask = payment;
      return false;
    },
  });
  // Ties an answer to the payment that was asked about. Whoever sends it back cannot change it.
  const question = createRequestStateCodec<{ payment: string }>({ key: randomBytes(32), ttlSeconds: 600 });

  const idOf = (meta: Record<string, unknown> | undefined, argument: string | undefined) => {
    const fromHost = meta?.[CALL_ID_META];
    if (fromHost === undefined) return argument ?? null;
    return callId.safeParse(fromHost).success ? (fromHost as string) : null;
  };
  const NO_ID = `This call has no usable ID, so a repeat could not be recognised. Nothing was sent. Give callId, or let the host send _meta["${CALL_ID_META}"].`;

  /** An error as text for the model. The reasons that are known to hold nothing private are given in full. */
  function explain(tool: string, e: unknown): CallToolResult {
    if (e instanceof PaymentRefused || e instanceof InvalidPayment) return refusal(`Not paid. ${e.message}`);
    if (e instanceof KeyConflict) return refusal("This call ID was already used for a payment with other details. Nothing was sent.");
    if (e instanceof CheckAccountInput) return refusal(e.message);
    log(`${tool}: ${e instanceof Error ? e.name : "unknown error"}`);
    if (tool === "payonce_check_account") return refusal("Horizon could not be read, or does not know this account. That says nothing about its payments.");
    return refusal("The outcome is not known yet. Do not pay again under a new ID. Repeat this call with the same ID, or ask payonce_status.");
  }

  return () => {
    const server = new McpServer({ name: "payonce", version: "0.0.0" }, { requestState: { verify: question.verify } });

    server.registerTool("payonce_pay", {
      title: "Pay once on Stellar testnet",
      description: "Pays a Stellar testnet account exactly once for each call ID. If a call times out or its answer is lost, repeat it with the same ID: that never pays twice. There is a spending cap, and new payments need an approval.",
      inputSchema: z.object({
        to: z.string().describe("Recipient, a Stellar account address (G...)"),
        amount: z.string().describe('Decimal text, such as "2.50"'),
        asset: z.string().default("native").describe('"native" for XLM, or "CODE:ISSUER"'),
        callId,
      }),
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: true },
    }, async ({ to, amount, asset, callId: argument }, ctx): Promise<CallToolResult | InputRequiredResult> => {
      const toolCallId = idOf(ctx.mcpReq._meta, argument);
      if (!toolCallId) return refusal(NO_ID);
      const payment: AgentPayment = { runId, toolCallId, to, asset, amount };
      const reply = inputResponse(ctx.mcpReq.inputResponses, "approve");
      const sameQuestion = ctx.mcpReq.requestState<{ payment: string }>()?.payment === fingerprint(payment);
      const approved = sameQuestion && acceptedContent(ctx.mcpReq.inputResponses, "approve", approval)?.approve === true;
      const call = { approved, ask: null as AgentPayment | null };
      try {
        const { state, evidence, reason } = await current.run(call, () => agent.pay(payment));
        return answer({ callId: toolCallId, state, transaction: evidence?.txHash ?? null, ledger: evidence?.ledger ?? null, reason });
      } catch (e) {
        if (!call.ask || !(e instanceof PaymentRefused)) return explain("payonce_pay", e);
        if (reply.kind === "elicit" && sameQuestion) return refusal("Not paid. The person did not approve this payment; nothing was sent.");
        return inputRequired({
          inputRequests: {
            approve: inputRequired.elicit({ message: `Pay ${amount} ${asset === "native" ? "XLM" : asset} to ${to} on Stellar testnet? (run "${runId}", call "${toolCallId}")`, requestedSchema: approval }),
          },
          requestState: await question.mint({ payment: fingerprint(payment) }),
        });
      }
    });

    server.registerTool("payonce_status", {
      title: "Status of a payment",
      description: "What is known about the payment of a call ID in this run. Sends nothing.",
      inputSchema: z.object({ callId }),
      annotations: { readOnlyHint: true, openWorldHint: false },
    }, async ({ callId: argument }, ctx) => {
      // Here the argument comes first: the host's ID is that of this question, not of the payment.
      const toolCallId = argument ?? idOf(ctx.mcpReq._meta, undefined);
      if (!toolCallId) return refusal(NO_ID);
      try {
        const found = agent.status({ runId, toolCallId });
        if (!found) return answer({ callId: toolCallId, state: null, note: "No payment was made for this ID in this run." });
        const { state, to, asset, amount, txHash, reason } = found;
        return answer({ callId: toolCallId, state, to, asset, amount, transaction: txHash, reason });
      } catch (e) {
        return explain("payonce_status", e);
      }
    });

    server.registerTool("payonce_check_account", {
      title: "Possible duplicates in an account",
      description: "Lists payments an account sent that look like one payment made more than once, from public history. Reads only. These are possible duplicates: it cannot know what was intended, and recurring payments look the same.",
      inputSchema: z.object({
        account: z.string().describe("A Stellar account address (G...)"),
        network: z.enum(["testnet", "mainnet"]).default("testnet"),
        from: z.string().optional().describe("First day or time in UTC, such as 2026-12-01"),
        to: z.string().optional().describe("Last day or time in UTC"),
        windowMinutes: z.number().optional().describe("Repeats within this many minutes count as strong. Default 10"),
      }),
      annotations: { readOnlyHint: true, openWorldHint: true },
    }, async ({ account, network, from, to, windowMinutes }) => {
      try {
        const r = await checkAccount(account, { network, from, to, windowMinutes, tries: 3, ...(network === "testnet" && horizonUrl && { horizonUrl }) });
        const more = r.possibleDuplicates.length - MOST_LISTED;
        return answer({ ...r, possibleDuplicates: r.possibleDuplicates.slice(0, MOST_LISTED), ...(more > 0 && { notListed: more }) });
      } catch (e) {
        return explain("payonce_check_account", e);
      }
    });
    return server;
  };
}
