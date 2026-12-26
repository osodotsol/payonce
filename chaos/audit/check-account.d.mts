export type Network = "testnet" | "mainnet";

export interface CheckAccountOptions {
  /** Which public ledger to read. Default "testnet". Mainnet is read only, like testnet: nothing here can sign. */
  network?: Network;
  /** Another Horizon server of the same network. */
  horizonUrl?: string;
  /** "2026-12-01", or a time in UTC such as "2026-12-01T08:00:00Z". Default: the account's first payment. */
  from?: string;
  /** The same. A date alone includes that whole day. Default: now. */
  to?: string;
  /** Payments repeated within this many minutes count as strong. Default 10. */
  windowMinutes?: number;
  /** The most operations to read, newest first. Default 10,000. `complete` says whether that was enough. */
  maxOperations?: number;
  /** How often and how patiently to ask Horizon again after an error. */
  tries?: number;
  pauseMs?: number;
}

export interface PossibleDuplicate {
  strength: "strong" | "weak";
  /** Why, and which of the payments that is true for. */
  reasons: { why: "receiptKey" | "memo" | "window" | "details"; text: string; hashes: string[] }[];
  recipient: string;
  /** The muxed address or ID, where one account stands for many recipients. */
  recipientMuxed?: string;
  /** "native" or "CODE:ISSUER". */
  asset: string;
  amount: string;
  /** How many such payments there are. */
  count: number;
  /** All of them, oldest first. */
  payments: { hash: string; at: string; ledger: number | null; link: string }[];
}

export interface AccountCheck {
  account: string;
  network: Network;
  source: string;
  readAt: string;
  from: string | null;
  to: string | null;
  windowMinutes: number;
  operationsRead: number;
  /** False if there was more to read than `maxOperations`. */
  complete: boolean;
  /** Successful payments the account made in the range. */
  payments: number;
  summary: { strong: number; weak: number; extraPayments: number };
  possibleDuplicates: PossibleDuplicate[];
  /** What this cannot know. Show it together with the result. */
  note: string;
}

export const NETWORKS: Record<Network, { horizonUrl: string; passphrase: string; explorer: string }>;
export const DEFAULT_WINDOW_MINUTES: number;
export const DEFAULT_MAX_OPERATIONS: number;
export const NOTE: string;
/** Something in the question has to change. Nothing was read. */
export class CheckAccountInput extends Error {}
export function parseTime(text: string, end?: boolean): number;
export function findPossibleDuplicates(account: string, operations: object[], options?: { windowMinutes?: number; explorer?: string }): Pick<AccountCheck, "payments" | "summary" | "possibleDuplicates">;
/** Read an account's payments from Horizon and list the possible duplicates. Needs no key. */
export function checkAccount(account: string, options?: CheckAccountOptions): Promise<AccountCheck>;
export function checkAccountLines(result: AccountCheck): string[];
export function assetLabel(asset: string): string;
