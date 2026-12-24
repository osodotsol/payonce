// payonce audit and payonce chaos: the same code as the repo's proof runs. Loaded only when asked for.

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { StrKey, type Keypair } from "@stellar/stellar-sdk";
import { HORIZON_URL, RECEIPT_CONTRACT, audit, auditLines, chaosOptions, friendbotAccount, isClean, rerunFlags, resultLines, runChaos } from "../../../../chaos/cli.mjs";
import * as lib from "../index.js";
import { DEFAULT_RPC_URL, UsageError, assertNoSecret, checkUrl } from "./config.js";

/** Replaced by tests, which run from the source and on a fast fake ledger. */
export interface ChaosParts {
  libraryUrl?: string;
  workerPath?: string;
  timing?: Record<string, number>;
}
type Print = (line: string) => void;

export async function runAudit(o: { cwd: string; manifest?: string; horizonUrl?: string; json?: boolean }, out: Print): Promise<number> {
  if (!o.manifest) throw new UsageError("usage: payonce audit --manifest <file>");
  const horizonUrl = checkUrl(o.horizonUrl ?? HORIZON_URL, "--horizon-url");
  let manifest: unknown;
  try {
    const text = readFileSync(resolve(o.cwd, o.manifest), "utf8");
    assertNoSecret([text]);
    manifest = JSON.parse(text);
  } catch (e) {
    if (e instanceof UsageError) throw e;
    throw new UsageError(`cannot read the manifest ${o.manifest}: ${(e as Error).message}`);
  }
  const result = await audit(manifest, { horizonUrl });
  if (o.json) out(JSON.stringify(result, null, 2));
  else auditLines(result).forEach(out);
  const clean = isClean(result.summary);
  if (!o.json) out(clean ? "PASS every expected payment landed exactly once" : "FAIL the ledger does not match the manifest");
  return clean ? 0 : 1;
}

export async function runChaosCommand(
  o: { cwd: string; flags: Parameters<typeof chaosOptions>[0]; rpcUrl?: string; horizonUrl?: string; receiptContract?: string; out?: string; funder: Keypair | null; parts?: ChaosParts },
  out: Print,
): Promise<number> {
  const options = usage(() => chaosOptions(o.flags));
  const rpcUrl = checkUrl(o.rpcUrl ?? DEFAULT_RPC_URL, "--rpc-url");
  const horizonUrl = checkUrl(o.horizonUrl ?? HORIZON_URL, "--horizon-url");
  const receiptContract = o.receiptContract ?? RECEIPT_CONTRACT;
  if (!StrKey.isValidContract(receiptContract)) throw new UsageError("--receipt-contract must be a contract address (C...)");
  if (!o.funder) out("no PAYONCE_SECRET: using a new account from Friendbot");
  const { data, files, passed } = await runChaos({
    lib,
    libraryUrl: o.parts?.libraryUrl ?? new URL("./index.js", import.meta.url).href,
    workerPath: o.parts?.workerPath ?? fileURLToPath(new URL("./chaos-worker.js", import.meta.url)),
    timing: o.parts?.timing,
    rpcUrl, horizonUrl, receiptContract, options, say: out,
    funder: o.funder ?? (await friendbotAccount()),
    outDir: resolve(o.cwd, o.out ?? "payonce-reports"),
    command: `payonce chaos ${rerunFlags(options)}`,
  });
  if (data.scenarios.length > 0) resultLines(data).forEach(out);
  data.failures.forEach((f) => out(`FAIL ${f}`));
  out(`report: ${files.markdown}`);
  out(`${passed ? "PASS" : "FAIL"} chaos`);
  return passed ? 0 : 1;
}

function usage<T>(f: () => T): T {
  try {
    return f();
  } catch (e) {
    throw new UsageError((e as Error).message);
  }
}
