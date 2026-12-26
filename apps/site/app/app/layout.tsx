import type { Metadata } from "next";
import type { ReactNode } from "react";
import { AppNav } from "@/components/app-nav";
import { latest } from "@/lib/site";

export const metadata: Metadata = { title: { default: "Overview", template: "%s | PayOnce" } };

export default function AppLayout({ children }: { children: ReactNode }) {
  return (
    <div className="shell">
      <AppNav contract={latest.data.receiptContract} />
      <div className="appmain">
        <div className="appbar"><p>Stellar testnet · no real funds</p><span className="pill">STELLAR TESTNET</span></div>
        <main id="main">{children}</main>
      </div>
    </div>
  );
}
