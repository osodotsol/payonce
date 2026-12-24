// Result codes: which ones allow another attempt, and what they mean in plain words (R7).

/**
 * On-chain failures that a fresh transaction can fix. Anything not listed stops for a human:
 * an unknown code must never lead to another payment.
 */
const RETRYABLE = new Set([
  "txBadSeq",
  "txBadMinSeqAgeOrGap",
  "txTooEarly",
  "txTooLate",
  "txInsufficientFee",
  "txInternalError",
  "invokeHostFunctionResourceLimitExceeded",
  "invokeHostFunctionEntryArchived",
  "invokeHostFunctionInsufficientRefundableFee",
  // The contract refused, without saying why. Only reached once the receipt is known to be
  // missing; the next attempt's simulation gives the real reason before anything is sent.
  "invokeHostFunctionTrapped",
]);

export function isRetryable(code: string): boolean {
  return RETRYABLE.has(code);
}

/** Submission errors that rebuilding cannot fix. Used only after the attempt is proven dead (R3). */
const HOPELESS_SUBMISSION = new Set([
  "txInsufficientBalance",
  "txNoAccount",
  "txBadAuth",
  "txBadAuthExtra",
  "txMalformed",
  "txNotSupported",
  "txMissingOperation",
]);

export function isHopelessSubmission(code: string): boolean {
  return HOPELESS_SUBMISSION.has(code);
}

const REASONS: Record<string, string> = {
  paymentNoTrust: "The recipient has no trustline for this asset. Ask them to add one.",
  paymentNoDestination: "The recipient account does not exist. It must be created and funded first.",
  paymentUnderfunded: "The payer does not have enough of this asset. Top up the payer account.",
  paymentSrcNoTrust: "The payer has no trustline for this asset.",
  paymentNotAuthorized: "The asset issuer has not authorised the recipient to hold this asset.",
  paymentSrcNotAuthorized: "The asset issuer has not authorised the payer to send this asset.",
  paymentLineFull: "The payment would exceed the recipient's trustline limit.",
  paymentNoIssuer: "The asset issuer account does not exist.",
  txInsufficientBalance: "The payer does not have enough XLM for the network fee and minimum balance.",
  txNoAccount: "The payer account does not exist.",
  payerNotFound: "The payer account does not exist. Create and fund it first.",
  opNoAccount: "The payer account does not exist.",
  txBadAuth: "The network rejected the signature. Check the signer and the network passphrase.",
  opBadAuth: "The network rejected the signature. Check the signer and the network passphrase.",
  txBadAuthExtra: "The transaction has signatures the payer account does not need.",
  // Error numbers of the token contract behind every Stellar asset.
  "Error(Contract, #6)": "The recipient or payer account does not exist.",
  "Error(Contract, #10)": "The payer does not have enough of this asset. Top up the payer account.",
  "Error(Contract, #11)": "The asset issuer has not authorised one of the accounts to use this asset.",
  "Error(Contract, #13)": "The payer or the recipient has no trustline for this asset.",
  receiptMismatch:
    "This key was already paid on-chain with a different recipient or amount. Check who else uses the same key.",
  outsideHistory:
    "The network no longer keeps records old enough to show whether this was paid. Check the payer's history before paying again.",
  tooManyAttempts: "Several attempts were made and none succeeded. Nothing was paid by them.",
};

/** Why a payment needs attention, in plain words. */
export function explain(code: string): string {
  return REASONS[code] ?? `The network refused this payment (${code}).`;
}
