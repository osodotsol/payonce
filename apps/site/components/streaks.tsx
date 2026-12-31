// Payments fly along their rails over the hero's photo, in amber. Drawn by hand, no data in it. Without motion it is a
// still picture. What happens to a payment is told by the story in front of it (hero-story.tsx).

const RAILS = [
  { y: 46, t: 13, d: -3, rest: 180 }, { y: 112, t: 17, d: -9, rest: 820 }, { y: 171, t: 11, d: -6, rest: 60 }, { y: 238, t: 19, d: -14, rest: 960 },
  { y: 322, t: 15, d: -2, rest: -140 }, { y: 404, t: 21, d: -11, rest: 1040 }, { y: 487, t: 14, d: -8, rest: -200 },
];
const style = (t: number, d: number, rest: number) => ({ "--t": `${t}s`, "--d": `${d}s`, "--rest": `${rest}px` }) as React.CSSProperties;

export const Streaks = () => (
  <svg className="streaks" viewBox="0 0 1440 800" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
    <defs>
      <linearGradient id="paid"><stop offset="0" stopColor="#ffb454" stopOpacity="0" /><stop offset="1" stopColor="#ffd79a" /></linearGradient>
    </defs>
    {RAILS.map(({ y, t, d, rest }) => (
      <g key={y} style={{ transform: "none", animation: "none" }}>
        <path className="rail" d={`M0 ${y + 1.5}H1440`} />
        <g style={style(t, d, rest)}><rect y={y} width="320" height="3" fill="url(#paid)" /><circle cx="320" cy={y + 1.5} r="3.5" fill="#ffe9c7" /></g>
      </g>
    ))}
  </svg>
);
