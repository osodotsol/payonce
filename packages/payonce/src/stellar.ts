// Helpers for working with Stellar RPC results. See docs/proof/spike-2026-12-23.md → "Learnings".

/** Anything with a 32-byte transaction hash, such as a stellar-sdk Transaction. */
export interface HasTxHash {
  hash(): Uint8Array;
}

/**
 * Hex-encoded transaction hash, 64 lowercase characters.
 * SDK 17.4's tx.hash() returns a Uint8Array; calling .toString("hex") on it directly is wrong.
 */
export function txHashHex(tx: HasTxHash): string {
  const bytes = tx.hash();
  if (bytes.length !== 32) throw new Error(`expected a 32-byte transaction hash, got ${bytes.length}`);
  return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString("hex");
}

/**
 * One spelling per code: the SDK's camelCase `type`. Its JSON form is snake_case, so
 * "tx_too_late" and "txTooLate" both become "txTooLate".
 */
function canonicalCode(code: string): string {
  return code.replace(/_([a-z0-9])/g, (_match, c: string) => c.toUpperCase());
}

/**
 * Extract the transaction-level result code from an RPC errorResult, in camelCase.
 * Handles every form seen: SDK 17.4's { type: "txTooLate" }, its JSON form "tx_too_late",
 * and the older XDR object whose result() has a switch().
 * Returns "none" when there is no errorResult, "unknown" when it has no result.
 */
export function resultCode(errorResult: unknown): string {
  if (errorResult === null || errorResult === undefined) return "none";
  if (typeof errorResult !== "object") return "unknown";

  const er = errorResult as { result?: unknown };
  const raw: unknown = typeof er.result === "function" ? (er.result as () => unknown)() : er.result;
  if (raw === null || raw === undefined) return "unknown";
  if (typeof raw === "string") return canonicalCode(raw);

  if (typeof raw === "object") {
    const r = raw as { switch?: unknown; type?: unknown };
    if (typeof r.switch === "function") {
      const sw = (r.switch as () => { name?: unknown })();
      if (sw && typeof sw.name === "string") return canonicalCode(sw.name);
    }
    if (typeof r.type === "string") return canonicalCode(r.type);
  }
  return JSON.stringify(raw) ?? "unknown";
}

/**
 * The most specific code in a transaction result. A failed transaction only says "txFailed"
 * at the top; the reason R7 needs (e.g. "paymentNoTrust") is on its operation.
 */
export function detailedResultCode(result: unknown): string {
  const top = resultCode(result);
  if (top !== "txFailed") return top;

  const ops = (result as { result?: { value?: unknown } }).result?.value;
  if (!Array.isArray(ops)) return top;
  for (const op of ops as { type?: string; value?: { value?: { type?: string } } }[]) {
    // Either the operation never ran (opNoAccount, ...) or its own result says why it failed.
    const code = op.type === "opInner" ? op.value?.value?.type : op.type;
    if (code && !code.endsWith("Success")) return canonicalCode(code);
  }
  return top;
}
