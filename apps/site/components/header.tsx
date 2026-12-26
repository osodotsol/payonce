"use client";

import { usePathname } from "next/navigation";
import { Logo } from "@/components/logo";
import { REPO } from "@/lib/links";

const LINKS = [["/app/live/", "Watch it live"], ["/app/check/", "Check an account"], ["/app/verify/", "Verify it yourself"], ["/docs/", "Docs"], [REPO, "GitHub"]] as const;

export function Header() {
  const path = usePathname();
  const links = LINKS.map(([href, name]) => <a key={href} href={href} aria-current={path === href ? "page" : undefined}>{name}</a>);
  return (
    <header className="top">
      <div>
        <Logo />
        <nav aria-label="Main" className="links">{links}</nav>
        <div className="end">
          <a className="button primary" href="/app/">Open the app</a>
          <details className="menu"><summary>Menu</summary><nav aria-label="Main, small screens">{links}</nav></details>
        </div>
      </div>
    </header>
  );
}
