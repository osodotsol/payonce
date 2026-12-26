"use client";

import { usePathname } from "next/navigation";

const PAGES = [["/lab/", "Lab"], ["/docs/", "Docs"], ["/explorer/", "Evidence"]] as const;

export function Nav() {
  const path = usePathname();
  return <nav aria-label="Main">{PAGES.map(([href, name]) => <a key={href} href={href} aria-current={path === href ? "page" : path.startsWith(href) ? "true" : undefined}>{name}</a>)}</nav>;
}
