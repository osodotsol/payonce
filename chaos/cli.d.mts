import type { Keypair } from "@stellar/stellar-sdk";

export interface Summary {
  expected: number;
  paidOnce: number;
  unexpected: number;
}
export interface ChaosOptions {
  payments: number;
  payers: number;
  scenarios: string[];
  seed: string;
}
export interface ChaosData {
  result: string;
  failures: string[];
  scenarios: unknown[];
}

export const HORIZON_URL: string;
export const RECEIPT_CONTRACT: string;

export function friendbotAccount(friendbotUrl?: string, options?: { tries?: number; pauseMs?: number }): Promise<Keypair>;
export function audit(manifest: unknown, options?: { horizonUrl?: string }): Promise<{ summary: Summary }>;
export function auditLines(result: { summary: Summary }): string[];
export function isClean(summary: Summary): boolean;
export function resultLines(data: ChaosData): string[];
export function chaosOptions(flags: { payments?: string; payers?: string; scenarios?: string; seed?: string; quick?: boolean }): ChaosOptions;
export function rerunFlags(options: ChaosOptions): string;
export function runChaos(o: {
  lib: unknown;
  libraryUrl: string;
  workerPath: string;
  rpcUrl?: string;
  horizonUrl?: string;
  funder: Keypair;
  receiptContract: string;
  options: ChaosOptions;
  timing?: Record<string, number>;
  outDir: string;
  command: string;
  say?: (line: string) => void;
}): Promise<{ data: ChaosData; files: { json: string; markdown: string; manifest: string }; passed: boolean }>;
