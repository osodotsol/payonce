import type { Metadata } from "next";
import type { ReactNode } from "react";
import { Jost, Urbanist } from "next/font/google";
import { CopyListener } from "@/components/copy";
import { Header } from "@/components/header";
import "./globals.css";

// Fetched once, when the site is built, and served by the site itself. A visitor's browser asks Google for nothing.
// The payout console has its own copies in apps/site/fonts/, with the licences.
const display = Urbanist({ subsets: ["latin"], variable: "--display" });
const text = Jost({ subsets: ["latin"], variable: "--text" });

export const metadata: Metadata = {
  title: { default: "PayOnce: Retry anything. Pay once.", template: "%s | PayOnce" },
  description: "A TypeScript library and a small Soroban contract that make each payment a Stellar app sends land once, through timeouts, crashes and restarts.",
};

export default function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" data-scroll-behavior="smooth" className={`${display.variable} ${text.variable}`}>
      <body>
        <a className="skip" href="#main">Skip to the content</a>
        <Header />
        {children}
        <CopyListener />
      </body>
    </html>
  );
}
