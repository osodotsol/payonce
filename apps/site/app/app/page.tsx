const TOOLS = [
  ["/app/live/", "Watch it live", "Two apps pay the same five people while replies get lost. See who gets paid twice.", "Start a run"],
  ["/app/check/", "Check an account", "Paste a Stellar address. See payments that look like the same payment sent twice.", "Check an address"],
  ["/app/replay/", "Replay a crash", "A payout app is stopped in the middle of its list. Follow how it finishes.", "See the replay"],
  ["/app/agent/", "Connect an agent", "Let your AI agent pay, with a spend cap and your approval.", "Get the settings"],
] as const;

export default function Overview() {
  return (
    <>
      <h1>Every payment, once.</h1>
      <p className="lead">Try PayOnce, check an account, or connect your AI agent.</p>
      <div className="three tools">
        {TOOLS.map(([href, name, what, go]) => <section key={href} className="card"><h2>{name}</h2><p>{what}</p><p className="cardfoot"><a className="button" href={href}>{go}</a></p></section>)}
      </div>
      <p className="under">Ready to add it to your own app? <a href="/docs/#quickstart">Start with the quickstart</a>.</p>
    </>
  );
}
