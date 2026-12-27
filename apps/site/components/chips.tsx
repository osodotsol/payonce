"use client";

import { useState } from "react";

export interface Chip { url: string; project: string; about: string; label: string }

/** The first few links, and a button for the others. */
export function Chips({ entries, first }: { entries: Chip[]; first: number }) {
  const [all, setAll] = useState(false);
  const more = entries.length - first;
  return (
    <ul className="chips">
      {entries.map((e, i) => <li key={e.url} hidden={!all && i >= first}><a href={e.url} title={e.about}>{e.project} <span className="quiet">{e.label.replace("issue ", "")}</span></a></li>)}
      {more > 0 && <li><button type="button" aria-expanded={all} onClick={() => setAll(!all)}>{all ? "Show fewer" : `+${more} more`}</button></li>}
    </ul>
  );
}
