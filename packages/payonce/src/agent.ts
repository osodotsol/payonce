// Payments for AI agents: `import { createAgentPayments } from "payonce/agent"`. A layer on top of PayOnce that
// uses its public API only.
//
// A tool call that is delivered or retried twice has the same run ID and call ID, so it pays once. What this
// cannot see: a model that decides to pay again makes a new call with a new ID, and that is a new payment. The
// spending cap and the approval hook are for that.

import { StrKey } from "@stellar/stellar-sdk";
import type { PayOnce, PayResult, PaymentStatus } from "./engine.js";
import type { Store } from "./store.js";
import { InvalidPayment, toUnits } from "./tx.js";

export interface AgentPayment {
  /** The agent's run or conversation, from your own code. Never let the model choose it. */
  runId: string;
  /** The ID the model provider gave this tool call. It must be the same when the call is retried. */
  toolCallId: string;
  to: string;
  /** "native" or "CODE:ISSUER". */
  asset: string;
  /** Decimal string, e.g. "2.50". */
  amount: string;
}

export interface AgentOptions {
  payonce: PayOnce;
  /** The store that `payonce` uses. The spending of each run is counted in it, so it survives a restart. */
  store: Store;
  /**
   * The most one run may spend, per asset, as decimal strings: { native: "20" }. Assets not listed are refused.
   * Counted before a payment is made and never given back, even if the payment fails.
   */
  spendCapPerRun: Record<string, string>;
  /** Asked before a new payment. Only `true` lets it through. Not asked again for a payment already accepted. */
  approve: (payment: AgentPayment) => boolean | Promise<boolean>;
}

/** Nothing was sent and nothing was saved. The same call may be tried again. */
export class PaymentRefused extends Error {
  constructor(readonly why: "notApproved" | "overCap", message: string) {
    super(message);
    this.name = "PaymentRefused";
  }
}

export interface AgentPayments {
  /** Pay for one tool call. A repeated call returns the result of the first and sends nothing. */
  pay(payment: AgentPayment): Promise<PayResult>;
  status(call: Pick<AgentPayment, "runId" | "toolCallId">): PaymentStatus | null;
}

/** The payment ID of a tool call. As JSON, so that no two pairs of IDs can give the same text. */
export function agentPaymentKey({ runId, toolCallId }: Pick<AgentPayment, "runId" | "toolCallId">): string {
  for (const [name, value] of Object.entries({ runId, toolCallId })) {
    if (typeof value !== "string" || value.trim() === "") throw new InvalidPayment(`${name} must be a text that is not empty`);
  }
  return `agent:${JSON.stringify([runId, toolCallId])}`;
}

export function createAgentPayments({ payonce, store, spendCapPerRun, approve }: AgentOptions): AgentPayments {
  if (typeof approve !== "function") throw new Error("approve must be a function");
  const caps = new Map(Object.entries(spendCapPerRun).map(([asset, max]) => [asset, BigInt(toUnits(max))]));
  /** Calls being decided on right now, so that a repeat does not ask or count a second time. */
  const deciding = new Map<string, Promise<unknown>>();

  /** Throws unless this new payment may be made. */
  async function decide(payment: AgentPayment): Promise<void> {
    const { runId, to, asset, amount } = payment;
    // What the model wrote is checked first, so that a slip neither asks a person nor uses up the cap.
    if (!StrKey.isValidEd25519PublicKey(to)) throw new InvalidPayment("to must be a Stellar account address (G...)");
    const units = BigInt(toUnits(amount));
    const cap = caps.get(asset) ?? 0n;
    if (units > cap) throw new PaymentRefused("overCap", `the cap for this run does not allow this payment in ${asset}; nothing was sent`);
    if ((await approve({ ...payment })) !== true) throw new PaymentRefused("notApproved", "this payment was not approved; nothing was sent");
    if (!store.addSpend(`payonce/agent-run|${JSON.stringify([runId, asset])}`, units, cap)) {
      throw new PaymentRefused("overCap", `this payment would pass the cap for this run in ${asset}; nothing was sent`);
    }
  }

  return {
    async pay(input) {
      const payment = { ...input }; // what is approved is what is paid, whatever the caller does meanwhile
      const key = agentPaymentKey(payment);
      while (deciding.has(key)) await deciding.get(key)?.catch(() => {});
      const { to, asset, amount } = payment;
      const pay = () => payonce.pay({ key, to, asset, amount });
      // Already accepted: PayOnce returns its result, or throws KeyConflict if the details are different.
      if (payonce.status(key)) return pay();
      // PayOnce saves the payment before it first waits, so a repeat that comes after this finds it.
      const decision = decide(payment).then(() => ({ paying: pay() }));
      deciding.set(key, decision);
      try {
        const { paying } = await decision;
        return await paying;
      } finally {
        deciding.delete(key);
      }
    },
    status: (call) => payonce.status(agentPaymentKey(call)),
  };
}
