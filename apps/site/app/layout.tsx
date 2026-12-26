import type { Metadata } from "next";
import type { ReactNode } from "react";
import localFont from "next/font/local";
import { CopyListener } from "@/components/copy";
import { Nav } from "@/components/nav";
import "./globals.css";

// The files are in the repo, so a build needs no font server. Licences: apps/site/fonts/.
const display = localFont({ src: "../fonts/besley.woff2", weight: "400 900", variable: "--display" });
const text = localFont({ src: "../fonts/public-sans.woff2", weight: "100 900", variable: "--text" });

export const metadata: Metadata = {
  title: { default: "PayOnce: Retry anything. Pay once.", template: "%s | PayOnce" },
  description: "A TypeScript library and a small Soroban contract that make each payment a Stellar app sends land once, through timeouts, crashes and restarts.",
};

export default function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={`${display.variable} ${text.variable}`}>
      <body>
        <a className="skip" href="#main">Skip to the content</a>
        <header className="top">
          <a href="/" className="name">PayOnce</a>
          <Nav />
        </header>
        <main id="main">{children}</main>
        <footer><p>Testnet only. MIT licence. Results are read from the repo&apos;s <code>evidence/</code> folder when the site is built, except live runs in the Lab and live lookups, which are marked.</p></footer>
        <CopyListener />
      </body>
    </html>
  );
}
