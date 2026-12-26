"use client";

import { useEffect, useState } from "react";

/** One listener for every copy button on the page. A page can have hundreds of them. */
export function CopyListener() {
  const [said, setSaid] = useState("");
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    async function onClick(event: MouseEvent) {
      const button = event.target instanceof Element ? event.target.closest<HTMLButtonElement>("button[data-copy]") : null;
      if (!button?.dataset.copy) return;
      let text = "Copied";
      try {
        await navigator.clipboard.writeText(button.dataset.copy);
      } catch {
        text = "Could not copy";
      }
      clearTimeout(timer);
      document.querySelector("button[data-said]")?.removeAttribute("data-said");
      button.dataset.said = text;
      setSaid(text);
      timer = setTimeout(() => { delete button.dataset.said; setSaid(""); }, 1800);
    }
    document.addEventListener("click", onClick);
    return () => { document.removeEventListener("click", onClick); clearTimeout(timer); };
  }, []);
  return <p className="hidden" role="status">{said}</p>;
}
