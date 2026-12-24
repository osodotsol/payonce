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
 * Extract the transaction result code from an RPC errorResult.
 * Handles both forms seen in the wild: a plain object ({ type: "tx_too_late" }) and an
 * XDR object whose result() has a switch() ({ type: "txTooLate" } via switch().name).
 * Returns "none" when there is no errorResult, "unknown" when it has no result.
 */
export function resultCode(errorResult: unknown): string {
  if (errorResult === null || errorResult === undefined) return "none";
  if (typeof errorResult !== "object") return "unknown";

  const er = errorResult as { result?: unknown };
  const raw: unknown = typeof er.result === "function" ? (er.result as () => unknown)() : er.result;
  if (raw === null || raw === undefined) return "unknown";

  if (typeof raw === "object") {
    const r = raw as { switch?: unknown; type?: unknown };
    if (typeof r.switch === "function") {
      const sw = (r.switch as () => { name?: unknown })();
      if (sw && typeof sw.name === "string") return sw.name;
    }
    if (typeof r.type === "string") return r.type;
  }
  return JSON.stringify(raw) ?? "unknown";
}
