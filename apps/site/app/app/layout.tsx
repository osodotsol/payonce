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
        <main id="main">{children}</main>
      </div>
    </div>
  );
}
