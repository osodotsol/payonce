import { PhotoCredit } from "@/components/hero-photo";
import { Logo } from "@/components/logo";

const COLUMNS = [
  ["Product", [["/app/live/", "Watch it live"], ["/app/check/", "Check an account"], ["/app/replay/", "Replay a crash"], ["/app/", "Open the app"]]],
  ["Developers", [["/docs/", "Docs"], ["/docs/#quickstart", "Quickstart"], ["/docs/#agents", "AI agents"], ["/docs/#console", "Payout console"]]],
] as const;

export const Footer = () => (
  <footer className="dark">
    <div className="wrap">
      <div className="foot">
        <div className="about">
          <Logo />
          <p className="tagline">Retry anything. Pay once.</p>
          <p className="small">PayOnce makes sure that a Stellar payment your app sends lands once, however often it is retried.</p>
        </div>
        {COLUMNS.map(([title, links]) => (
          <nav key={title} aria-label={title}><h2>{title}</h2><ul>{links.map(([href, name]) => <li key={name}><a href={href}>{name}</a></li>)}</ul></nav>
        ))}
        <div><h2>About</h2><ul><li>Built at Stellar Hacks: Full Orbit 2026</li><li>MIT licence</li></ul></div>
      </div>
      <div className="last small"><p>Demo runs on Stellar testnet. No real money.</p><p><PhotoCredit /></p></div>
    </div>
  </footer>
);
