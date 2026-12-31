// The problem and the fix, as a small loop behind the hero. First without PayOnce: a payment, a lost reply, a retry, two
// payments. Then with PayOnce: the retry is refused. Drawn in CSS (globals.css); without motion it shows the good end.
// It is decoration: the headline says the same in words.

const Act = ({ name, kind }: { name: string; kind: "without" | "with" }) => (
  <div className={`act ${kind}`}>
    <p className="who">{name}</p>
    <div className="lane">
      <span>Your app</span>
      <div className="track">
        <i className="dot pay" /><i className="dot reply" /><i className="dot again" />
        <b className="lost">reply lost</b>
        {kind === "with" && <b className="refused">Already paid</b>}
      </div>
      <span>Ada <i className="coin first">50</i><i className="coin second">50</i></span>
    </div>
  </div>
);

export const HeroStory = () => <div className="story" aria-hidden="true"><Act name="Without PayOnce" kind="without" /><Act name="With PayOnce" kind="with" /></div>;
