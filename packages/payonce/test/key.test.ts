import { describe, expect, it } from "vitest";
import { intentKey, keyToHex } from "../src/key.js";

describe("intentKey", () => {
  it("returns 32 bytes", () => {
    const k = intentKey("payonce-test", "payroll-2026-12:emp-23");
    expect(k).toBeInstanceOf(Uint8Array);
    expect(k).toHaveLength(32);
  });

  it("matches the documented encoding: sha256(utf8(namespace + NUL + businessKey))", () => {
    // Reference vector computed independently with node:crypto.
    expect(keyToHex(intentKey("payonce-test", "payroll-2026-12:emp-23"))).toBe(
      "82d46f6f4725b88b50011a14bee6e2a7c14b387b8f82204ae00528979482b6ab",
    );
  });

  it("is deterministic", () => {
    expect(keyToHex(intentKey("ns", "a"))).toBe(keyToHex(intentKey("ns", "a")));
  });

  it("separates namespaces", () => {
    expect(keyToHex(intentKey("ns1", "a"))).not.toBe(keyToHex(intentKey("ns2", "a")));
  });

  it("separates business keys", () => {
    expect(keyToHex(intentKey("ns", "a"))).not.toBe(keyToHex(intentKey("ns", "b")));
  });

  it("is not ambiguous across the separator", () => {
    // ("a", "bc") and ("ab", "c") must not collide.
    expect(keyToHex(intentKey("a", "bc"))).not.toBe(keyToHex(intentKey("ab", "c")));
  });

  it("rejects empty parts and NUL characters", () => {
    expect(() => intentKey("", "a")).toThrow();
    expect(() => intentKey("ns", "")).toThrow();
    expect(() => intentKey("a\0b", "c")).toThrow();
    expect(() => intentKey("ns", "a\0b")).toThrow();
  });
});

describe("keyToHex", () => {
  it("encodes lowercase hex", () => {
    expect(keyToHex(new Uint8Array([0, 15, 16, 255]))).toBe("000f10ff");
  });
});
