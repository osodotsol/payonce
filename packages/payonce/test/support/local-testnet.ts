// A whole pretend testnet on this machine, for dry runs: RPC, Horizon and Friendbot at one address.

import { FakeRpc } from "./fake-rpc.js";
import { startWireRpc } from "./wire-rpc.js";

export async function startLocalTestnet(ledgerMs: number): Promise<{ url: string; stop: () => Promise<unknown> }> {
  const { url, stop } = await startWireRpc(new FakeRpc(), ledgerMs);
  return { url, stop };
}
