// Payment key derivation (R1): hash (namespace, businessKey) to 32 bytes.

import { createHash } from "node:crypto";

const SEPARATOR = "\u0000";

function checkPart(name: string, value: string): void {
  if (value.length === 0) throw new Error(`${name} must not be empty`);
  if (value.includes(SEPARATOR)) throw new Error(`${name} must not contain a NUL character`);
}

/**
 * Derive the 32-byte payment key for a business key inside a namespace.
 * The hash input is UTF-8 of `${namespace}\0${businessKey}`; neither part may be empty
 * or contain NUL, so the pair is unambiguous.
 */
export function intentKey(namespace: string, businessKey: string): Uint8Array {
  checkPart("namespace", namespace);
  checkPart("businessKey", businessKey);
  const digest = createHash("sha256").update(`${namespace}${SEPARATOR}${businessKey}`, "utf8").digest();
  return new Uint8Array(digest.buffer, digest.byteOffset, digest.byteLength);
}

/** Lowercase hex of a key (or any byte array). */
export function keyToHex(key: Uint8Array): string {
  return Buffer.from(key.buffer, key.byteOffset, key.byteLength).toString("hex");
}
