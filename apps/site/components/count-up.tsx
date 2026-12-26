"use client";

import { useEffect, useRef, useState } from "react";

/** A figure that counts up once, when it is first seen. The page holds the real one from the start, for everybody without motion or script. */
export function CountUp({ value }: { value: number }) {
  const [shown, setShown] = useState(value);
  const at = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!value || !at.current || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let frame = 0;
    const seen = new IntersectionObserver(([entry]) => {
      if (!entry?.isIntersecting) return;
      seen.disconnect();
      const began = performance.now();
      const step = (now: number) => {
        const part = Math.min(1, Math.max(0, now - began) / 900);
        setShown(Math.round(value * (1 - (1 - part) ** 3)));
        if (part < 1) frame = requestAnimationFrame(step);
      };
      frame = requestAnimationFrame(step);
    });
    seen.observe(at.current);
    return () => { seen.disconnect(); cancelAnimationFrame(frame); setShown(value); };
  }, [value]);
  return <span ref={at}><span aria-hidden="true">{shown.toLocaleString("en-US")}</span><span className="hidden">{value.toLocaleString("en-US")}</span></span>;
}
