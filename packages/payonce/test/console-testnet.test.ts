// scripts/live/console-testnet.mjs on a pretend testnet: the real launcher and console, really killed. Proves the
// script's logic, and that it can fail; only a real run says anything about testnet.

import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Keypair, Networks } from "@stellar/stellar-sdk";
import { describe, expect, it } from "vitest";
import { FakeRpc } from "./support/fake-rpc.js";
import { startWireRpc } from "./support/wire-rpc.js";

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- plain JavaScript modules
const load = (path: string): Promise<any> => import(/* @vite-ignore */ new URL(`../../../${path}`, import.meta.url).href);
const HOOK = `--import=${new URL("./support/use-test-build.mjs", import.meta.url).href}`;
const PEOPLE = 6;

async function run() {
  const [{ scenario }, { newReport, passes }, { RECEIPT_CONTRACT }] = await Promise.all([load("scripts/live/console-testnet.mjs"), load("scripts/live/lib.mjs"), load("chaos/run.mjs")]);
  const report = newReport("console-testnet", () => {});
  await scenario({
    report, script: "scripts/console-dry-run.mjs", watchMs: 30, patienceMs: 150_000,
    env: { DRY_PEOPLE: String(PEOPLE), DRY_LEDGER_MS: "150", DRY_RECEIPT_CONTRACT: RECEIPT_CONTRACT, NODE_OPTIONS: HOOK, PORT: "0" },
    say: () => {},
  });
  const { data } = report;
  data.result = passes(data, null) ? "PASS" : "FAIL";
  data.network = Networks.TESTNET;
  return { data, failed: data.checks.filter((c: { ok: boolean }) => !c.ok).map((c: { label: string }) => c.label.slice(0, 2)) as string[] };
}

describe("the live script for console:testnet on a pretend testnet", () => {
  it("passes when the killed console pays everyone once and its repeats send nothing, and verify accepts the report", async () => {
    const { data, failed } = await run();
    expect(failed).toEqual([]);
    expect(data.checks.map((c: { label: string }) => c.label.slice(0, 2))).toEqual(["R1", "R2", "R3", "R4", "R5", "R6", "R7"]);
    expect(data.observations["after the restart"].banner).toMatch(/^Found \d unfinished payments? from before\. Going on finishes them; nobody is paid twice\.$|^The \d+ unfinished payments? from before (is|are) finished\.$/);
    expect(data.observations["what the console said to the repeats"]).toEqual(Array(3).fill(`${PEOPLE} already paid. 0 sent. 0 XLM moved.`));
    expect(data.transactions).toHaveLength(PEOPLE + 1); // and the one that created the accounts
    expect(JSON.stringify(data)).not.toMatch(/(?<![A-Z2-7])S[A-Z2-7]{55}(?![A-Z2-7])/);

    const { checkConsoleTestnet } = await load("scripts/verify.mjs");
    expect(checkConsoleTestnet(data)).toMatchObject({ problems: [], counted: { expected: PEOPLE, paidOnce: PEOPLE, missing: 0 } });
    const wrong = (change: (d: typeof data) => void) => {
      const copy = structuredClone(data);
      change(copy);
      return checkConsoleTestnet(copy).problems.join("\n") as string;
    };
    expect(wrong((d) => { d.observations.label = "a customer's run"; })).toMatch(/not labelled as our own testnet run/);
    expect(wrong((d) => { d.observations["per recipient"][0].id = "other"; })).toMatch(/does not follow from its payment ID/);
    expect(wrong((d) => { d.observations["what the console said to the repeats"][1] = "5 already paid. 1 sent."; })).toMatch(/a repeat did more than nothing/);
    expect(wrong((d) => { d.receiptContract = null; })).toMatch(/which receipt contract/);
    expect(wrong((d) => { d.observations["per recipient"][0].hashes = []; })).toMatch(/but the transactions give/);
  }, 300_000);
});

describe("stopping console:testnet with Ctrl+C, and the command that it prints to go on", () => {
  it("goes on with the same payer, list and store, and pays everyone once", async () => {
    const fake = new FakeRpc();
    const world = await startWireRpc(fake, 150);
    const dir = mkdtempSync(join(tmpdir(), "payonce-console-resume-"));
    const url = (path: string) => JSON.stringify(new URL(`../../../${path}`, import.meta.url).href);
    // The launcher as the command uses it. A line on its input stands for Ctrl+C, which Windows cannot send to one process.
    const script = `
      const [{ launchConsole }, { RpcClient }, { rpc }] = await Promise.all([import(${url("scripts/console-launch.mjs")}), import("payonce"), import("@stellar/stellar-sdk")]);
      process.stdin.once("data", () => process.emit("SIGINT"));
      await launchConsole({
        client: new RpcClient({ rpcUrl: process.env.WORLD, networkPassphrase: ${JSON.stringify(Networks.TESTNET)}, server: new rpc.Server(process.env.WORLD, { allowHttp: true }) }),
        friendbotUrl: process.env.WORLD, pollMs: 25, folder: process.env.FOLDER, file: process.env.LIST, restart: "the command",
        people: Array.from({ length: 6 }, (_, i) => ({ id: "p-" + i, name: "P" + i, amount: i + 1 + ".25" })),
        env: { RECEIPT_CONTRACT: "", RPC_URL: process.env.WORLD, HORIZON_URL: process.env.WORLD, POLL_MS: "25", LOCK_TTL_MS: "600" },
      });`;
    const launch = async () => {
      const child = spawn(process.execPath, [HOOK, "--input-type=module", "-e", script], { env: { ...process.env, WORLD: world.url, FOLDER: join(dir, "run"), LIST: join(dir, "list.csv"), PORT: "0" } });
      let output = "";
      for (const stream of [child.stdout, child.stderr]) stream.on("data", (d) => { output += d; });
      const address = () => /payout console: (http:\S+)/.exec(output)?.[1];
      await expect.poll(address, { timeout: 60_000 }).toBeTruthy();
      const read = async () => (await (await fetch(`${address()}/api/batch`)).json()) as { payer: string; finished: boolean; running: boolean; banner: string | null; rows: { state: string }[]; summary: { paidOnce: number } };
      const post = (path: string, body?: string) => fetch(`${address()}/api/${path}`, { method: "POST", headers: { "x-payout-console": "1" }, body });
      const stop = async () => {
        const code = new Promise((r) => child.once("exit", r));
        child.stdin.write("stop\n");
        return code;
      };
      return { read, post, stop, output: () => output };
    };
    const landed = () => fake.history().filter((t) => t.status === "SUCCESS").length;
    try {
      const first = await launch();
      expect(first.output()).toContain("to go on with this run after Ctrl+C: the command");
      const { payer } = await first.read();
      await first.post("batch", readFileSync(join(dir, "list.csv"), "utf8"));
      await first.post("pay");
      await expect.poll(async () => (await first.read()).summary.paidOnce, { timeout: 60_000, interval: 20 }).toBeGreaterThanOrEqual(2);
      expect(await first.stop()).toBe(0);
      expect(first.output()).toContain("stopped. To go on with the same payer, list and store: the command");
      expect(first.output()).not.toContain("starting it again");
      const before = landed();

      const second = await launch();
      expect(second.output()).toContain(`going on with the earlier run. payer: ${payer}`);
      expect(second.output()).toContain(`its payout list: ${join(dir, "list.csv")}`);
      expect(second.output()).not.toContain("payer made");
      await expect.poll(async () => (await second.read()).finished, { timeout: 60_000 }).toBe(true);
      expect(await second.read()).toMatchObject({ payer, summary: { paidOnce: 6 } });
      expect(landed()).toBeGreaterThan(before);
      const all = landed();
      await second.post("pay");
      await expect.poll(async () => (await second.read()).banner, { timeout: 60_000 }).toBe("6 already paid. 0 sent. 0 XLM moved.");
      expect(landed()).toBe(all);
      await second.stop();

      const secret = /PAYER_SECRET=(S\w+)/.exec(readFileSync(join(dir, "run", ".env.local"), "utf8"))?.[1] as string;
      expect(Keypair.fromSecret(secret).publicKey()).toBe(payer);
      expect(first.output() + second.output()).not.toContain(secret);
    } finally {
      await world.stop();
      rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    }
  }, 300_000);
});

describe("starting the console for somebody", () => {
  it("takes the port it is asked for, and another one if that is in use", async () => {
    const { freePort } = await load("scripts/console-launch.mjs");
    const { createServer } = await import("node:net");
    const taken = createServer().listen(0, "127.0.0.1");
    await new Promise((r) => taken.once("listening", r));
    const { port } = taken.address() as { port: number };
    const other = await freePort(port);
    expect(other).toBeGreaterThan(0);
    expect(other).not.toBe(port);
    await new Promise((r) => taken.close(r));
    expect(await freePort(port)).toBe(port);
  });

  it("writes a list that the console accepts", async () => {
    const [{ csvOf }, { readPayouts }] = await Promise.all([load("scripts/console-launch.mjs"), load("apps/console/lib/csv.mjs")]);
    const people = ["Ada", "Ben"].map((name, i) => ({ id: `payroll-1:${name}`, name, address: Keypair.random().publicKey(), amount: `${i + 1}.25` }));
    expect(readPayouts(csvOf(people), { payer: Keypair.random().publicKey(), mode: "receipt" })).toMatchObject({ problems: [], rows: people });
  });
});
