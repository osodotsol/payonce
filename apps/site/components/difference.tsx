import { Columns, ColumnsKey } from "@/components/marks";
import { Seen } from "@/components/seen";
import { lostReplies } from "@/lib/site";

/** The two senders of one recorded run, in plain words. Its figures are the ones that `npm run stats` puts in the README (a test compares them). */
export const Difference = () => (
  <section className="band" aria-labelledby="difference">
    <div className="wrap">
      <h2 id="difference" className="intro">The difference</h2>
      <p className="lead">The same {lostReplies.people} people, paid on Stellar testnet while replies got lost: by a simple app that tries again, and by PayOnce.</p>
      <figure className="bars">
        <Seen>{lostReplies.senders.map(({ who, times, again }) => (
          <div key={who} className="row"><p><strong>{who}</strong> <span className={again ? "wrong" : "ok"}>{again} of {times.length} people paid more than once</span></p><Columns who={who} times={times} tallest={Math.max(...times)} step={26} /></div>
        ))}</Seen>
        <figcaption className="small">One column is one person. <ColumnsKey /></figcaption>
      </figure>
    </div>
  </section>
);
