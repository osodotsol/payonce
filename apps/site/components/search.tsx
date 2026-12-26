"use client";

import { useRef, useState } from "react";
import { Copy } from "@/components/marks";
import { runUrl } from "@/lib/links";

interface Index { pages: { run: string; scenario: string; label: string }[]; entries: [value: string, page: number, note: string, row: string][] }

/** Looks through the recorded payments only. Nothing is asked of the network but this site's own index file. */
export function Search() {
  const index = useRef<Promise<Index> | null>(null);
  const [found, setFound] = useState<{ text: string; hits: { value: string; note: string; label: string; href: string }[]; total: number } | null>(null);

  async function search(form: FormData) {
    const text = String(form.get("q")).trim();
    if (text.length < 4) return setFound({ text: "Type at least 4 characters of a hash or an address.", hits: [], total: 0 });
    try {
      index.current ??= fetch("/search-index.json").then((r) => (r.ok ? r.json() : Promise.reject(new Error())));
      const { pages, entries } = await index.current;
      const hits = entries.filter(([value]) => value.toLowerCase().startsWith(text.toLowerCase()));
      setFound({
        text: hits.length ? `${hits.length} found` : "Not in our recorded runs. To ask testnet itself, use the live lookup further down.",
        total: hits.length,
        hits: hits.slice(0, 20).map(([value, page, note, row]) => {
          const p = pages[page]!;
          return { value, note, label: p.label, href: `${runUrl(p.run, p.scenario)}#${row}` };
        }),
      });
    } catch {
      index.current = null;
      setFound({ text: "The search index could not be loaded. Try again.", hits: [], total: 0 });
    }
  }

  return (
    <div className="box">
      <form action={search}>
        <label htmlFor="q">Find a recorded payment by its transaction hash or its recipient</label>
        <div className="actions"><input id="q" name="q" className="mono" autoComplete="off" spellCheck={false} placeholder="First characters are enough" /><button className="button primary">Search</button></div>
      </form>
      <div role="status">{found && <p>{found.text}{found.total > 20 && ", first 20 shown"}</p>}</div>
      {found && found.hits.length > 0 && (
        <ul className="hits">{found.hits.map((h) => <li key={h.value + h.href}><a className="mono" href={h.href}>{h.value}</a><Copy value={h.value} what="value" /><br />{h.note}. {h.label}</li>)}</ul>
      )}
    </div>
  );
}
