// Payments fly along their rails over the hero's photo, in amber. On some rails a second payment follows (red) and is
// refused at a mark, so the first one is paid once (green).
// Drawn by hand, no data in it. Without motion it is a still picture.

const RAILS: { y: number; t: number; d: number; rest: number; at?: number }[] = [
  { y: 46, t: 13, d: -3, rest: 180 }, { y: 112, t: 17, d: -9, rest: 820, at: 1010 }, { y: 171, t: 11, d: -6, rest: 60 },
  { y: 238, t: 19, d: -14, rest: 960 }, { y: 322, t: 15, d: -2, rest: -140, at: 130 }, { y: 404, t: 21, d: -11, rest: 1040 },
  { y: 487, t: 14, d: -8, rest: -200 }, { y: 561, t: 18, d: -4, rest: 900, at: 1120 }, { y: 634, t: 12, d: -10, rest: 240 },
  { y: 697, t: 16, d: -1, rest: 640, at: 250 }, { y: 758, t: 20, d: -13, rest: 20 },
];
const style = (t: number, d: number, rest: number, at = 0) => ({ "--t": `${t}s`, "--d": `${d}s`, "--rest": `${rest}px`, "--at": `${at}px` }) as React.CSSProperties;

export const Streaks = () => (
  <svg className="streaks" viewBox="0 0 1440 800" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
    <defs>
      <linearGradient id="paid"><stop offset="0" stopColor="#ffb454" stopOpacity="0" /><stop offset="1" stopColor="#ffd79a" /></linearGradient>
      <linearGradient id="retry"><stop offset="0" stopColor="#ff6a4d" stopOpacity="0" /><stop offset="1" stopColor="#ff6a4d" /></linearGradient>
    </defs>
    {RAILS.map(({ y, t, d, rest, at }) => (
      <g key={y} style={{ transform: "none", animation: "none" }}>
        <path className="rail" d={`M0 ${y + 1.5}H1440`} />
        <g style={style(t, d, rest)}><rect y={y} width="320" height="3" fill="url(#paid)" /><circle cx="320" cy={y + 1.5} r="3.5" fill={at === undefined ? "#ffe9c7" : "#5fd38d"} /></g>
        {at !== undefined && (
          <>
            <g className="stopped" style={style(t, d + t * 0.72, at, at)}><rect y={y} width="200" height="3" fill="url(#retry)" /></g>
            <path className="tick" d={`M${at + 208} ${y - 9}V${y + 12}`} />
          </>
        )}
      </g>
    ))}
  </svg>
);
