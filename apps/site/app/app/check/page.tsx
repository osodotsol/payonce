import type { Metadata } from "next";
import { CheckAccount } from "@/components/check-account";
import { Code, Proof } from "@/components/parts";
import { addOns, exampleAccount, raw } from "@/lib/site";

export const metadata: Metadata = { title: "Check an account" };

export default function CheckPage() {
  return (
    <>
      <h1>Check an account</h1>
      <p className="lead">Lists the payments an account sent that look like one payment made more than once, with the reason and every transaction. It cannot know what was intended: a salary paid each month looks the same.</p>
      <p><Proof of={addOns.checkAccount} /> · <a href={raw("PROTOCOL-audit-account.txt")}>pass rules</a></p>
      <div className="box"><CheckAccount example={exampleAccount} /></div>
      <section className="box" aria-labelledby="meaning">
        <h2 id="meaning">What strong and weak mean</h2>
        <ul className="plain">
          <li>Every entry is two or more successful payments with the same recipient, asset and amount.</li>
          <li><strong>Strong:</strong> some of them have the same memo or the same PayOnce receipt key, or were made within the window of each other.</li>
          <li><strong>Weak:</strong> none of these. Recurring payments usually end up here.</li>
          <li><strong>Both are questions, not verdicts.</strong> A deposit address may need the same memo every time, and somebody may be paid twice in ten minutes on purpose. Compare with your own records.</li>
          <li>It looks at payments, path payments and transfers made by a contract that the account itself called.</li>
        </ul>
      </section>
      <section className="box" aria-labelledby="where">
        <h2 id="where">Where the answer comes from</h2>
        <p>Your browser asks Stellar&apos;s public testnet server, Horizon, directly. It reads; it cannot sign or send, and it needs no key. This site does not see which account you check. Testnet is reset from time to time, and then its old payments are gone.</p>
        <p>The same check on the command line, in the repo, after <code>npm run build</code>. It can read mainnet too:</p>
        <Code label="Command to check an account">{"node packages/payonce/dist/cli.js check-account G... --from 2026-12-01 --window 10"}</Code>
      </section>
    </>
  );
}
