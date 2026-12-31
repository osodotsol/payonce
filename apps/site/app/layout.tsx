import type { Metadata } from "next";
import type { ReactNode } from "react";
import localFont from "next/font/local";
import { CopyListener } from "@/components/copy";
import { Header } from "@/components/header";
import "./globals.css";

// The files are in the repo, so a build needs no font server. Licences: apps/site/fonts/.
const display = localFont({ src: "../fonts/newsreader.woff2", weight: "200 800", variable: "--display" });
const text = localFont({ src: "../fonts/public-sans.woff2", weight: "100 900", variable: "--text" });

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
