// The logic behind the site's app pages: the check in the visitor's browser, the crash timeline, the receipt, the
// Lab's steps and the old addresses. On the real evidence; Horizon is a table in memory: no network.

import { readdirSync, readFileSync } from "node:fs";
import { Address, Keypair, nativeToScVal, scValToNative, xdr } from "@stellar/stellar-sdk";
import { beforeAll, describe, expect, it, vi } from "vitest";

const ROOT = new URL("../../../", import.meta.url);
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- modules of another workspace
const load = (path: string): Promise<any> => import(/* @vite-ignore */ new URL(path, ROOT).href);
const text = (path: string) => readFileSync(new URL(path, ROOT), "utf8");
const EVIDENCE = new URL("evidence/", ROOT);
const FULL = "reports/chaos-2026-12-24T15-57-28-877Z";

interface Tx { hash: string; successful: boolean; ledger: number; source_account: string; paging_token: string }
interface Files { reportName: string; report: string; manifestName: string; manifest: string; sums: string }

describe("the check in the browser", () => {
  let files: Files;
  let byAccount: Map<string, Tx[]>;
  const all = () => new Map([...byAccount.values()].flat().map((t) => [t.hash, t]));

  beforeAll(() => {
    files = { reportName: `${FULL}.json`, report: text(`evidence/${FULL}.json`), manifestName: `${FULL}.manifest.json`, manifest: text(`evidence/${FULL}.manifest.json`), sums: text("evidence/SHA256SUMS") };
    // A Horizon that knows what the report says. Each payment was sent by the payer the manifest planned for it.
    const data = JSON.parse(files.report);
    const manifest = JSON.parse(files.manifest);
    const payerOf = new Map(manifest.expected.map((e: { businessKey: string; payer: string }) => [e.businessKey, e.payer]));
    byAccount = new Map(manifest.payers.map((p: string) => [p, []]));
    let n = 0;
    for (const t of data.scenarios.flatMap((s: { runs: { transactions: object[] }[] }) => s.runs).flatMap((r: { transactions: object[] }) => r.transactions)) {
      const payer = (payerOf.get(t.payment) ?? manifest.payers[0]) as string;
      byAccount.get(payer)!.push({ hash: t.hash, successful: t.outcome.startsWith("paid"), ledger: t.ledger, source_account: payer, paging_token: String(++n) });
    }
    byAccount.set("FUNDER", data.setup.map((hash: string) => ({ hash, successful: true, ledger: 1, source_account: "FUNDER", paging_token: String(++n) })));
  });

  const horizon = (table = byAccount, network = "Test SDF Network ; September 2015") => async (url: string) => {
    const { pathname, searchParams } = new URL(url);
    const [, kind, id] = pathname.split("/");
    if (!kind) return { network_passphrase: network };
    if (kind === "transactions") return [...table.values()].flat().find((t) => t.hash === id) ?? null;
    const from = Number(searchParams.get("cursor") ?? 0);
    const list = table.get(id as string);
    return list ? { _embedded: { records: list.filter((t) => Number(t.paging_token) > from).slice(0, Number(searchParams.get("limit"))) } } : null;
  };
  const verify = async (f: Files, get = horizon()) => (await load("apps/site/lib/verify.ts")).verifyReport({ files: f, get }) as Promise<{ verdict: string; checks: { label: string; problems: string[] }[] }>;
  const problems = (r: { checks: { problems: string[] }[] }) => r.checks.flatMap((c) => c.problems).join("\n");
  /** The table with one transaction replaced, or left out. */
  const changed = (hash: string, change: Partial<Tx> | null) => new Map([...byAccount].map(([a, list]) => [a, list.flatMap((t) => (t.hash !== hash ? [t] : change ? [{ ...t, ...change }] : []))]));

  it("ends in VERIFY OK on the untouched report, and tells how far it is", async () => {
    const { verifyReport } = await load("apps/site/lib/verify.ts");
    const seen: { done: number; total: number }[] = [];
    const result = await verifyReport({ files, get: horizon(), onProgress: (p: { done: number; total: number }) => seen.push(p) });
    expect(problems(result)).toBe("");
    expect(result.verdict).toBe("VERIFY OK");
    expect(seen[0]?.done).toBe(0);
    expect(seen.at(-1)).toMatchObject({ done: all().size, total: all().size });
  });

  it("ends in VERIFY FAILED when one hash of the report is changed", async () => {
    const first = JSON.parse(files.report).scenarios[0].runs[1].transactions[0].hash as string;
    const result = await verify({ ...files, report: files.report.replaceAll(first, "ab".repeat(32)) });
    expect(result.verdict).toBe("VERIFY FAILED");
    expect(problems(result)).toMatch(/has changed since its checksum was written/);
    expect(problems(result)).toMatch(/abab is not on Horizon/);
    expect(problems(result)).toContain(`${first} is on Horizon, but not in the report`);
  });

  it("ends in VERIFY FAILED when a count is changed, even with a checksum made to match", async () => {
    const data = JSON.parse(files.report);
    data.scenarios[0].runs[0].audit.paidMoreThanOnce = 0;
    const report = JSON.stringify(data);
    const { createHash } = await import("node:crypto");
    const sum = createHash("sha256").update(report).digest("hex");
    const result = await verify({ ...files, report, sums: files.sums.replace(new RegExp(`[0-9a-f]{64}(  ${FULL}\\.json)`), `${sum}$1`) });
    expect(result.verdict).toBe("VERIFY FAILED");
    expect(result.checks[0]?.problems).toEqual([]);
    expect(problems(result)).toMatch(/S1 naive: the report's counts do not follow/);
  });

  it("ends in VERIFY FAILED when Horizon disagrees, forgets, is another network or does not answer", async () => {
    const hash = JSON.parse(files.report).scenarios[1].runs[2].transactions[5].hash as string;
    for (const [get, why] of [
      [horizon(changed(hash, { successful: false })), /Horizon says failed/],
      [horizon(changed(hash, { ledger: 1 })), /Horizon says 1/],
      [horizon(changed(hash, null)), /is not on Horizon/],
      [horizon(byAccount, "Public Global Stellar Network ; September 2015"), /not on testnet/],
      [() => Promise.reject(new Error("Horizon did not answer")), /did not answer/],
    ] as const) {
      const result = await verify(files, get as ReturnType<typeof horizon>);
      expect(result.verdict).toBe("VERIFY FAILED");
      expect(problems(result)).toMatch(why);
    }
  });

  it("reports text that is no JSON as a failure, not as a crash", async () => {
    expect((await verify({ ...files, report: "<html>" })).verdict).toBe("VERIFY FAILED");
  });

  it("asks again after a refusal, takes 404 as an answer, and gives up in plain words", async () => {
    const { patientGet } = await load("apps/site/lib/verify.ts");
    const answers = (...statuses: number[]) => { let i = 0; return async () => new Response('{"a":1}', { status: statuses[Math.min(i++, statuses.length - 1)] }); };
    expect(await patientGet({ pauseMs: 1, fetcher: answers(429, 503, 200) })("https://x/")).toEqual({ a: 1 });
    expect(await patientGet({ pauseMs: 1, fetcher: answers(404) })("https://x/")).toBeNull();
    await expect(patientGet({ pauseMs: 1, tries: 2, fetcher: answers(429) })("https://x/")).rejects.toThrow(/status 429.*says nothing about the evidence/);
  });
});

describe("the recorded crash and the recorded receipt", () => {
  const root = decodeURIComponent(EVIDENCE.pathname).replace(/^\/([A-Za-z]:)/, "$1");

  it("tells the console kill in order: 5 landed before the restart, 20 in the end, each once", async () => {
    const { consoleKill } = await load("apps/site/lib/evidence.ts");
    const kill = consoleKill(root);
    expect([kill.before.paidOnce, kill.after.paidOnce, kill.again.paidOnce, kill.again.paidMoreThanOnce]).toEqual([5, 20, 20, 0]);
    expect(kill.payments).toHaveLength(20);
    expect(new Set(kill.payments.map((p: { hash: string }) => p.hash)).size).toBe(20);
    expect(kill.payments.map((p: { early: boolean }) => p.early)).toEqual([...Array(5).fill(true), ...Array(15).fill(false)]);
    expect(kill).toMatchObject({ signal: "SIGKILL", setup: [{ ledger: 6436072 }] });
  });

  it("lists every live report, newest first, and counts a transaction once", async () => {
    const { countTransactions, liveReports, loadReports } = await load("apps/site/lib/evidence.ts");
    const live = liveReports(root);
    const files = readdirSync(new URL("live/", EVIDENCE)).filter((f) => f.endsWith(".json"));
    expect(live.map((r: { file: string }) => r.file).sort()).toEqual(files.map((f) => `live/${f}`).sort());
    const times = live.map((r: { startedAt: string }) => r.startedAt);
    expect(times).toEqual([...times].sort().reverse());
    const reports = loadReports(root);
    expect(countTransactions(reports, [...live, ...live])).toBe(countTransactions(reports, live));
  });

  it("names the receipt as the contract does, and says 'paid once' only if testnet's answers agree", async () => {
    const { receiptProof } = await load("apps/site/lib/evidence.ts");
    const { ledgerKey, readReceipt } = await load("apps/site/lib/lookup.ts");
    const proof = receiptProof(root);
    expect(Buffer.from(await ledgerKey(proof.paymentId, proof.namespace)).toString("hex")).toBe(proof.key);
    expect(proof.refused.hash).not.toBe(proof.hash);

    const entry = (name: string, value: xdr.ScVal) => new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol(name), val: value });
    const held = (to = proof.to) => xdr.ScVal.scvMap([
      entry("amount", nativeToScVal(BigInt(proof.amount.replace(".", "")), { type: "i128" })), entry("ledger", nativeToScVal(proof.ledger, { type: "u32" })),
      entry("to", new Address(to).toScVal()), entry("token", new Address(proof.contract).toScVal()),
    ]);
    expect(scValToNative(held())).toMatchObject({ to: proof.to });
    const testnet = (receipt: xdr.ScVal, tx: object | null) => async (url: string) =>
      url.includes("/transactions/")
        ? new Response(JSON.stringify(tx ?? {}), { status: tx ? 200 : 404 })
        : new Response(JSON.stringify({ result: { results: [{ xdr: receipt.toXdr("base64") }] } }));
    const tx = { successful: true, ledger: proof.ledger, created_at: "", source_account: proof.payer, fee_charged: "1" };
    expect(await readReceipt(proof, testnet(held(), tx))).toEqual({ ledger: proof.ledger, paidOnce: true });
    expect(await readReceipt(proof, testnet(held(), { ...tx, ledger: 1 }))).toMatchObject({ paidOnce: false });
    expect(await readReceipt(proof, testnet(held(Keypair.random().publicKey()), tx))).toMatchObject({ paidOnce: false });
    expect(await readReceipt(proof, testnet(xdr.ScVal.scvVoid(), tx))).toBeNull();
    expect(await readReceipt(proof, testnet(held(), null))).toBeNull();
    await expect(readReceipt(proof, () => Promise.reject(new Error("offline")))).rejects.toThrow(/did not answer/);
  });
});

it("where the site says how long a receipt lasts, it is what was measured, not the comment in the contract (F-69)", () => {
  expect(text("evidence/receipt-lifetime.md").replaceAll("\r\n", "\n")).toMatch(/The ledger gives 120,960, about\s+7 days/);
  expect(text("apps/site/components/live-receipt.tsx")).toContain("Receipts last about 7 days,");
  expect(text("apps/site/lib/site.ts")).not.toContain("TTL_EXTEND");
});

describe("the pages for users", () => {
  /** The pages and everything they show. The recorded runs and the check have pages of their own, linked from the README. */
  const PAGES = ["app/(site)/page.tsx", "app/(site)/docs/page.tsx", "app/not-found.tsx", ...["page", "layout", "live/page", "check/page", "replay/page", "agent/page"].map((p) => `app/app/${p}.tsx`)];
  const PARTS = ["app-nav", "check-account", "chips", "difference", "footer", "header", "kill-timeline", "lab", "built-with", "developers", "hero-story", "how-steps", "real-payment", "still", "tabs"].map((p) => `components/${p}.tsx`);
  const shown = (file: string) => text(`apps/site/${file}`).replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$|@\/lib\/evidence|result\.evidence\.txHash/gm, "");

  it.each([...PAGES, ...PARTS])("%s has no words, codes or links that are for judges", (file) => {
    for (const no of [/naive sender/i, /\bjudges?\b/i, /not counted/i, /\bscenario/i, /\bS\d[a-c]?\b/, /\bF-?\d\d\b/, /PROTOCOL-/, /#limits|>Limits/, /every transaction checkable/i, /\/app\/(runs|verify)\//, /runUrl|raw\(/, /\bevidence\b/i]) expect(shown(file)).not.toMatch(no);
  });

  it("no page offers an npm package that is not published; the code comes from GitHub", () => {
    for (const file of [...PAGES, ...PARTS]) expect(shown(file)).not.toMatch(/npm (i|install|add) +payonce|npx payonce/);
    expect(text("apps/site/components/developers.tsx")).toContain("git clone ${REPO}.git");
  });

  it("the address of the repo is only where it is needed to install: the developer section and the quickstart", () => {
    const using = [...PAGES, ...PARTS].filter((file) => /\bREPO\b|osodotsol/.test(shown(file)));
    expect(using.sort()).toEqual(["app/(site)/docs/page.tsx", "components/developers.tsx"]);
    expect(shown("app/(site)/docs/page.tsx").match(/\bREPO\b/g)).toHaveLength(2); // the import, and the command
  });

  it("the header and the footer link only to pages of the site that exist", () => {
    const links = (file: string) => [...shown(file).matchAll(/\["(\/[^"]*)", "([^"]+)"\]/g)].map((m) => [m[1], m[2]]);
    expect(links("components/header.tsx").map(([, name]) => name)).toEqual(["Watch it live", "Check an account", "Docs"]);
    expect(links("components/footer.tsx").map(([, name]) => name)).toEqual(["Watch it live", "Check an account", "Replay a crash", "Open the app", "Docs", "Quickstart", "AI agents", "Payout console"]);
    for (const [href] of links("components/footer.tsx")) {
      const [path, anchor] = (href as string).split("#") as [string, string?];
      const page = text(`apps/site/app/${path.startsWith("/app/") ? path.slice(1) : `(site)${path}`}page.tsx`);
      if (anchor) expect(page).toContain(`id="${anchor}"`);
    }
  });

  it("the site and the payout console have the same two fonts", () => {
    expect(text("apps/site/app/layout.tsx")).toContain('import { Jost, Urbanist } from "next/font/google"');
    for (const font of ["Urbanist", "Jost"]) {
      expect(text("apps/console/public/style.css")).toContain(`font-family: ${font}; src: url("/${font.toLowerCase()}.woff2")`);
      expect(text("docs/CREDITS.md")).toContain(`[${font}](https://fonts.google.com/specimen/${font})`);
      expect(text(`apps/site/fonts/${font.toLowerCase()}-LICENSE.txt`)).toContain("SIL Open Font License");
    }
  });

  it("the logos are files of our own, without scripts or links, and each one is credited", () => {
    const used = [...text("apps/site/components/built-with.tsx").matchAll(/\["[^"]+", "([a-z]+)"\]/g)].map((m) => m[1]);
    const files = readdirSync(new URL("apps/site/public/logos/", ROOT));
    expect([...new Set(used)].map((n) => `${n}.svg`).sort()).toEqual(files.sort());
    for (const file of files) {
      expect(text(`apps/site/public/logos/${file}`)).not.toMatch(/<script|href|url\(/);
      expect(text("docs/CREDITS.md")).toContain(`\`${file}\``);
    }
    expect(text("docs/CREDITS.md")).toContain("No endorsement is implied.");
  });

  it("everything that moves is inside the rule for people who did not ask for less motion", () => {
    const css = text("apps/site/app/globals.css").replaceAll("\r\n", "\n");
    const from = css.indexOf("@media (prefers-reduced-motion: no-preference) {");
    const to = css.indexOf("\n}\n", from);
    const outside = css.slice(0, from) + css.slice(to);
    expect(outside).not.toMatch(/@keyframes|@view-transition|scroll-behavior: smooth/);
    expect([...outside.matchAll(/animation[a-z-]*: *([^;]+)/g)].map((m) => m[1])).toEqual(["none !important"]);
    expect(css).not.toMatch(/url\(["']?(https?:)?\/\//);
  });

  it("the page that sends payments says that it is a demo, once", () => {
    expect(shown("components/lab.tsx").split("Demo runs on Stellar testnet. No real money.")).toHaveLength(2);
  });

  it("the pages for judges stay where the README and JUDGES.md link to them", () => {
    for (const page of ["runs", "verify"]) {
      expect(text(`apps/site/app/app/${page}/page.tsx`)).toContain("export default function");
      for (const doc of ["README.md", "JUDGES.md"]) expect(text(doc)).toContain(`https://payonce-lemon.vercel.app/app/${page}/`);
    }
  });

  it("the chart on the landing page has the figures that npm run stats puts in the README", async () => {
    vi.stubEnv("PAYONCE_ROOT", decodeURIComponent(ROOT.pathname).replace(/^\/([A-Za-z]:)/, "$1"));
    const { lostReplies } = await load("apps/site/lib/site.ts");
    vi.unstubAllEnvs();
    expect(lostReplies.senders.map((s: { who: string }) => s.who)).toEqual(["Without PayOnce", "With PayOnce"]);
    for (const [i, name] of ["naive", "receipt"].entries()) {
      const { times, again } = lostReplies.senders[i] as { times: number[]; again: number };
      expect(text("README.md")).toContain(`counts chaos S1 ${name}: ${times.length} payments, ${times.filter((n) => n === 1).length} once, ${again} more than once, `);
    }
  });
});

it("the projects are the rows of docs/market-evidence.md that have a link", async () => {
  const { marketEntries } = await load("apps/site/lib/evidence.ts");
  const source = text("docs/market-evidence.md").replaceAll("\r\n", "\n");
  const { found, entries } = marketEntries(source);
  expect(found).toBe("23 Dec 2026");
  expect(entries).toHaveLength(11);
  expect(entries.map((e: { project: string }) => e.project)).not.toContain("Fortexa");
  expect(() => marketEntries("nothing")).toThrow(/no table/);
});

describe("the steps of a live run", () => {
  const row = (naive: string, payonce: string, sent = 0, lost = 0) => ({ naive, payonce, sent: { naive: sent, payonce: 0 }, lost: { naive: lost, payonce: 0 } });
  const steps = async (soFar: object) => ((await load("apps/site/lib/lab/steps.ts")).labSteps(soFar) as { state: string; detail: string }[]);

  it("goes from the accounts to the count", async () => {
    const states = async (s: object) => (await steps(s)).map((x) => x.state).join(" ");
    expect(await states({ started: false, notes: [], rows: [], counted: false })).toBe("now waiting waiting waiting waiting");
    expect(await states({ started: true, notes: [], rows: [row("PAYING", "SENT", 1)], counted: false })).toBe("done now waiting now waiting");
    expect(await states({ started: true, notes: [], rows: [row("PAYING", "SENT", 2, 1)], counted: false })).toBe("done now now now waiting");
    expect(await states({ started: true, notes: [], rows: [row("PAID", "CONFIRMED", 2, 1)], counted: false })).toBe("done done done done now");
    expect(await states({ started: true, notes: [], rows: [row("PAYING", "SENT", 2, 1)], counted: true })).toBe("done done done done done");
  });

  it("does not claim accounts were created or replies lost when none were", async () => {
    const done = await steps({ started: true, notes: [], rows: [row("PAID", "CONFIRMED", 2)], counted: true });
    expect([done[0]?.detail, done[2]?.detail, done[3]?.detail]).toEqual(["not needed, they exist", "none this time", "1 of 1 paid"]);
    expect((await steps({ started: false, notes: ["Creating 5 recipient accounts."], rows: [], counted: false }))[0]?.detail).toBe("new recipients");
  });
});

it("the MCP settings on the site are ones the server accepts, and hold no key", async () => {
  const { MCP_CONFIG } = await load("apps/site/lib/snippets.ts");
  const { settings } = await load("packages/payonce-mcp/src/settings.ts");
  const { command, args, env } = JSON.parse(MCP_CONFIG).mcpServers.payonce;
  expect([command, args[0].endsWith("/packages/payonce-mcp/dist/main.js")]).toEqual(["node", true]);
  expect(env.PAYONCE_SECRET).toBe("${PAYONCE_SECRET}");
  expect(settings({ ...env, PAYONCE_SECRET: Keypair.random().secret() })).toMatchObject({ runId: "run-1", cap: { native: "5" }, approval: "ask" });
});

it("every old address leads to a page of the app", async () => {
  const { REDIRECTS } = await load("apps/site/lib/redirects.ts");
  const to = Object.fromEntries(REDIRECTS.map((r: { source: string; destination: string }) => [r.source, r.destination]));
  expect(to).toEqual({ "/lab": "/app/live/", "/explorer": "/app/runs/", "/explorer/check": "/app/check/", "/explorer/:run": "/app/runs/:run/", "/explorer/:run/:scenario": "/app/runs/:run/:scenario/" });
  // The fixed address has to come before the pattern that would take it for a run.
  expect(Object.keys(to).indexOf("/explorer/check")).toBeLessThan(Object.keys(to).indexOf("/explorer/:run"));
});
