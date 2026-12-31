"use client";

import { useRef, useState, type KeyboardEvent, type ReactNode } from "react";

/** Tabs with arrow keys. All panels lie in the same place, so the page does not move when one is chosen. */
export function Tabs({ label, tabs }: { label: string; tabs: { name: string; panel: ReactNode }[] }) {
  const [at, setAt] = useState(0);
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);
  function onKeyDown(e: KeyboardEvent) {
    const to = { ArrowRight: at + 1, ArrowLeft: at - 1, Home: 0, End: tabs.length - 1 }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    const next = (to + tabs.length) % tabs.length;
    setAt(next);
    buttons.current[next]?.focus();
  }
  return (
    <div className="tabbed">
      <div role="tablist" aria-label={label} className="tabs" onKeyDown={onKeyDown}>
        {tabs.map(({ name }, i) => <button key={name} ref={(b) => { buttons.current[i] = b; }} type="button" role="tab" id={`tab-${i}`} aria-controls={`panel-${i}`} aria-selected={i === at} tabIndex={i === at ? 0 : -1} onClick={() => setAt(i)}>{name}</button>)}
      </div>
      <div className="panels">{tabs.map(({ name, panel }, i) => <div key={name} role="tabpanel" id={`panel-${i}`} aria-labelledby={`tab-${i}`} className={i === at ? "shown" : undefined}>{panel}</div>)}</div>
    </div>
  );
}
