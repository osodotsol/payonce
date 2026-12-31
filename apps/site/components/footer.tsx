import { PhotoCredit } from "@/components/hero-photo";
import { Columns, ColumnsKey } from "@/components/marks";
import { Seen } from "@/components/seen";
import { REPO, lostReplies } from "@/lib/site";

/** The two senders of one recorded run, in plain words. Its figures are the ones that `npm run stats` puts in the README (a test compares them). */
export function Footer() {
  return (
    <footer className="dark">
      <div className="wrap">
        <nav aria-label="Footer" className="foot">
          <ul><li><a href={REPO}>GitHub</a></li><li><a href="/docs/">Docs</a></li></ul>
          <ul><li><a href={`${REPO}/blob/main/LICENSE`}>MIT licence</a></li><li className="small"><PhotoCredit /></li></ul>
        </nav>
        <figure className="bars">
          <figcaption className="small">
            The same {lostReplies.people} people, paid on Stellar testnet while replies got lost: by a simple app that tries again, and by PayOnce. One column is one person. <ColumnsKey />
          </figcaption>
          <Seen>{lostReplies.senders.map(({ who, times, again }) => (
            <div key={who} className="row"><p className="small"><strong>{who}</strong>: {again} of {times.length} people paid more than once</p><Columns who={who} times={times} tallest={Math.max(...times)} step={26} /></div>
          ))}</Seen>
        </figure>
      </div>
    </footer>
  );
}
