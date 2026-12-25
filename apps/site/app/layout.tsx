import type { Metadata } from "next";
import type { ReactNode } from "react";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "PayOnce: Retry anything. Pay once.", template: "%s | PayOnce" },
  description: "A TypeScript library and a small Soroban contract that make each payment a Stellar app sends land once, through timeouts, crashes and restarts.",
};

export default function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <a className="skip" href="#main">Skip to the content</a>
        <header className="top">
          <a href="/" className="name">PayOnce</a>
          <nav aria-label="Main"><a href="/lab/">Lab</a><a href="/docs/">Docs</a><a href="/explorer/">Evidence</a></nav>
        </header>
        <main id="main">{children}</main>
        <footer><p>Testnet only. MIT licence. Results are read from the repo&apos;s <code>evidence/</code> folder when the site is built, except live runs in the Lab and live lookups, which are marked.</p></footer>
      </body>
    </html>
  );
}
