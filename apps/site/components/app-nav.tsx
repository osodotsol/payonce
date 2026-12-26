"use client";

import { usePathname } from "next/navigation";
import { REPO, contractUrl } from "@/lib/links";

const ICONS: Record<string, string> = {
  Overview: "M3 3h6v6H3zM11 3h6v6h-6zM3 11h6v6H3zM11 11h6v6h-6z",
  "Watch it live": "M2 10h4l2-6 4 12 2-6h4",
  "Check an account": "M9 3a6 6 0 1 0 0 12A6 6 0 0 0 9 3zM13.5 13.5 18 18",
  "Replay a crash": "M4 10a6 6 0 1 0 2-4.5M4 3v4h4",
  "Connect an agent": "M7 2v5M13 2v5M4 7h12v3a6 6 0 0 1-12 0zM10 16v3",
  Runs: "M3 5h14M3 10h14M3 15h14",
  Verify: "M10 2l7 3v5c0 4-3 7-7 8-4-1-7-4-7-8V5zM7 10l2 2 4-4",
  Contract: "M10 2l7 4v8l-7 4-7-4V6zM3 6l7 4 7-4M10 10v8",
  Source: "M7 5l-5 5 5 5M13 5l5 5-5 5",
  "Back to the site": "M17 10H4M9 5l-5 5 5 5",
};
const Icon = ({ name }: { name: string }) => <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true"><path d={ICONS[name]} fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" strokeLinecap="round" /></svg>;

const PAGES = [["/app/", "Overview"], ["/app/live/", "Watch it live"], ["/app/check/", "Check an account"], ["/app/replay/", "Replay a crash"], ["/app/agent/", "Connect an agent"], ["/app/runs/", "Runs"], ["/app/verify/", "Verify"]] as const;

export function AppNav({ contract }: { contract: string }) {
  const path = usePathname();
  const here = [...PAGES].reverse().find(([href]) => path === href || (href !== "/app/" && path.startsWith(href)));
  const list = (
    <ul>
      {PAGES.map(([href, name]) => <li key={href}><a href={href} aria-current={here?.[0] === href ? (path === href ? "page" : "true") : undefined}><Icon name={name} />{name}</a></li>)}
      {([[contractUrl(contract), "Contract"], [REPO, "Source"]] as const).map(([href, name]) => <li key={name}><a href={href}><Icon name={name} />{name}<span className="out" aria-hidden="true">↗</span></a></li>)}
    </ul>
  );
  const back = <ul className="back"><li><a href="/"><Icon name="Back to the site" />Back to the site</a></li></ul>;
  return (
    <>
      <nav aria-label="App" className="side">{list}{back}</nav>
      <details className="appmenu"><summary>{here?.[1] ?? "App"}: all pages of the app</summary><nav aria-label="App, small screens">{list}{back}</nav></details>
    </>
  );
}
