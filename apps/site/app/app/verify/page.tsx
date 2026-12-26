import type { Metadata } from "next";
import { Code } from "@/components/parts";
import { Receipt, Recheck } from "@/components/verify-parts";
import { raw } from "@/lib/site";

export const metadata: Metadata = { title: "Verify it yourself" };

export default function VerifyPage() {
  return (
    <>
      <h1>Verify it yourself</h1>
      <p className="lead">Paid once only when the ledger says so. You do not have to believe our counts: make them again.</p>
      <section className="box" aria-labelledby="browser"><h2 id="browser">In this browser</h2><Recheck /></section>
      <section aria-label="One real receipt"><Receipt /></section>
      <section className="box" aria-labelledby="repo">
        <h2 id="repo">In the repo</h2>
        <p>With Node 24. You need no key and no account, not even <code>npm install</code>.</p>
        <Code label="Command to verify against the public ledger">npm run verify</Code>
        <p>This checks that no evidence file has changed, counts the payments of the newest chaos run and of the demo again, and compares every transaction in them with Horizon. The last line should be <code>VERIFY OK</code>.</p>
        <Code label="Command to verify without a network">npm run verify -- --offline</Code>
        <p>The same without the network: checksums and counts only. Change one character in any file in <code>evidence/</code> and run it again. It should end in <code>VERIFY FAILED</code>.</p>
        <p>The checksums: <a href={raw("SHA256SUMS")}>SHA256SUMS</a>. Testnet is reset from time to time. After a reset the old transactions are gone, and the online check fails for that reason.</p>
      </section>
    </>
  );
}
