"use client";

import { useEffect, useRef, type ReactNode } from "react";

/** Plays the animations inside it once, when it comes into view. The page is whole without this: only what is still below the
    screen when the page starts is held back, and never for people who asked for less motion. */
export function Seen({ children, className, as: Tag = "div" }: { children: ReactNode; className?: string; as?: "div" | "li" }) {
  const at = useRef<HTMLElement>(null);
  useEffect(() => {
    const box = at.current!;
    if (matchMedia("(prefers-reduced-motion: reduce)").matches || box.getBoundingClientRect().top < innerHeight) return;
    box.dataset.motion = "wait";
    const watch = new IntersectionObserver(([entry]) => {
      if (!entry?.isIntersecting) return;
      watch.disconnect();
      box.dataset.motion = "play";
    }, { threshold: 0.35 });
    watch.observe(box);
    return () => { watch.disconnect(); delete box.dataset.motion; };
  }, []);
  return <Tag ref={at as never} className={className}>{children}</Tag>;
}
