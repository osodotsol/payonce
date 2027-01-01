// What kind each test is, and which tests are the named attacks of the Security Lab. One list for all: the table at the
// end of `npm test`, `npm run test:attack`, and the generated tables in the README.

/** The kinds, in the order of the table. "contract" is counted by cargo, not here. */
export const TYPES = {
  unit: "Unit: one part at a time, with a fake network, or none",
  integration: "Integration: whole programs, local servers and real process kills, on a fake ledger",
  attack: "Attack and fuzz: the named attacks and the seeded fuzz",
  live: "Live-script tests: the testnet scripts, run offline on a fake ledger",
};

const FILES = {
  unit: ["agent", "check-account", "check-repo", "client", "engine", "evidence-scripts", "fake-rpc", "key", "known-limits", "lookup", "naive", "record", "site", "site-app", "snippets", "stellar", "store", "test-types", "transitions", "tx", "verify"],
  integration: ["audit", "chaos-run", "cli", "console", "console-parts", "demo", "example", "lab", "mcp", "proxy"],
  attack: ["fuzz"],
  live: ["chaos-scripts", "console-kill", "console-testnet", "live-scripts", "mainnet-scan", "token-kill"],
};

/** `test` is the start of the test's own name, as written in the file. */
export const ATTACKS = [
  { attack: "Same key twice", expected: "The stored result comes back. Nothing is sent", file: "engine", test: "R1: one intent per key: paying again returns the stored result and never sends" },
  { attack: "Same key, different amount, recipient or asset", expected: "`KeyConflict`. Nothing is sent", file: "engine", test: "F14: same key, different recipient, amount or asset: KeyConflict, nothing sent" },
  { attack: "Crash between sign and send", expected: "`resume()` sends the saved bytes. Paid once", file: "engine", test: "F08: a crash after saving, before sending, resumes and pays once" },
  { attack: "Crash after send, before the result is saved", expected: "`resume()` finds the payment. Sent once, paid once", file: "engine", test: "F09: a crash after sending, before the result is saved, does not pay again" },
  { attack: "Two workers retry at once, one store", expected: "One pays, the other waits. Same result", file: "engine", test: "F10: two workers on one store: one pays, the other waits and gets the same result" },
  { attack: "Four processes race for one lock", expected: "Exactly one gets it", file: "store", test: "four processes racing for one lock: one gets it (F10)" },
  { attack: "Two servers retry at once, separate stores, receipt mode", expected: "One transaction pays. Both end `CONFIRMED`", file: "engine", test: "F11: two servers with separate stores: one transaction pays, both end CONFIRMED" },
  { attack: "The transaction expired and never landed", expected: "A new one is built only after the first is proven dead. Paid once", file: "engine", test: "F06: expired and never landed builds a new attempt that pays once" },
  { attack: "Not found, but not proven dead yet", expected: "No second transaction until it is missing twice, a ledger apart, after expiry", file: "engine", test: "R4: no second attempt until the first is seen missing twice, a ledger apart, after expiry" },
  { attack: "`TRY_AGAIN_LATER` after the payment landed", expected: "The reply is only a hint. Paid once", file: "engine", test: "F02: TRY_AGAIN_LATER is only a hint, even after the payment landed" },
  { attack: "`DUPLICATE` for a payment that never arrived", expected: "It keeps looking the hash up. Paid once", file: "engine", test: "F03: DUPLICATE is only a hint: it keeps looking the hash up" },
  { attack: "The ledger says only \"trapped\" and hides `AlreadyPaid`", expected: "The receipt decides: found means paid, missing means try again. Paid once", file: "engine", test: "F-10: a trapped pay reads the receipt: found confirms, missing tries again" },
  { attack: "Random faults, crashes, stalls and racing workers", expected: "Every key lands at most once, in every seeded run", file: "fuzz", test: ["classic: every key lands at most once and every intent is final", "receipt: every key lands at most once and every intent is final"] },
];

const starts = (a) => [a.test].flat();
/** The file's short name: "engine" for ".../test/engine.test.ts". */
export const shortName = (path) => path.replaceAll("\\", "/").split("/").at(-1).replace(/\.test\.ts$/, "");
export const isAttack = (file, name) => ATTACKS.some((a) => a.file === file && starts(a).some((s) => name.startsWith(s)));

/** Throws for a file that is on no list, so that a new one cannot be left out of the count. */
export function typeOf(file, name) {
  if (isAttack(file, name)) return "attack";
  const type = Object.keys(FILES).find((t) => FILES[t].includes(file));
  if (!type) throw new Error(`${file}.test.ts has no type: add it to test/support/test-types.mjs`);
  return type;
}

/** Tests are `{ file, name, state }`. Gives the attacks with how many of their tests passed; a name that is missing or did not pass is a problem. */
export function judgeAttacks(tests) {
  return ATTACKS.map((a) => {
    const found = starts(a).map((s) => tests.filter((t) => t.file === a.file && t.name.startsWith(s)));
    const all = found.flat();
    return { ...a, passed: all.filter((t) => t.state === "passed").length, ok: found.every((f) => f.length > 0) && all.every((t) => t.state === "passed") };
  });
}
