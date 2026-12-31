"use client";

import { useState } from "react";

/** Stops and starts everything on the page that moves in a loop. */
export function Still() {
  const [still, setStill] = useState(false);
  return (
    <button type="button" className="still" onClick={() => { document.documentElement.toggleAttribute("data-still", !still); setStill(!still); }}>
      {still ? "Play motion" : "Pause motion"}
    </button>
  );
}
