"use client";

import { useState } from "react";
import { CountUp } from "@/components/count-up";

export interface Figure { name: string; value: number; says: string }

/** One large figure, and buttons to choose which. */
export function BigNumber({ figures }: { figures: Figure[] }) {
  const [at, setAt] = useState(0);
  const { name, value, says } = figures[at]!;
  return (
    <>
      <div className="tabs" role="group" aria-label="Which figure">
        {figures.map((f, i) => <button key={f.name} type="button" aria-pressed={i === at} onClick={() => setAt(i)}>{f.name}</button>)}
      </div>
      <div aria-live="polite">
        <p className="digit"><CountUp key={name} value={value} /></p>
        <p className="lead">{says}</p>
      </div>
    </>
  );
}
