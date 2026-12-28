// Checks every link in the public documents: files and headings in the repo, and web addresses.
// Command: npm run check-links
// Proves: no link in the documents that visitors read is dead.
//
//   node scripts/check-links.mjs --offline   files and headings only
//
// Links to this repo on GitHub cannot be checked while it is private; they are listed. Some sites refuse automated
// requests; these are listed too, never counted as good. It only reads.

import { existsSync, readFileSync } from "node:fs";
import { setDefaultAutoSelectFamilyAttemptTimeout } from "node:net";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const DOCS = ["README.md", "JUDGES.md", "hackathon.md", "SECURITY.md", "AI_USAGE.md", "docs/market-evidence.md", "docs/HOW-WE-BUILT.md", "docs/CREDITS.md", "docs/ROADMAP.md", "packages/payonce-mcp/README.md", "apps/console/README.md", "apps/site/README.md"];
const OWN = "https://github.com/osodotsol/payonce";
// Node gives each address of a server 250 ms to answer, which is too short on a slow line.
setDefaultAutoSelectFamilyAttemptTimeout(5_000);
const REFUSED = [401, 403, 405, 429];

const prose = (text) => text.replace(/^```[\s\S]*?^```/gm, "");
export const linksIn = (text) => [...new Set([...prose(text).matchAll(/\]\(<?([^)\s>]+)>?\)|<(https?:\/\/[^>\s]+)>/g)].map((m) => m[1] ?? m[2]))];
/** The anchors that GitHub gives to the headings. */
export const anchorsIn = (text) => new Set([...prose(text).matchAll(/^#+ (.+)$/gm)].map((m) => m[1].replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").trim().toLowerCase().replace(/[^\p{L}\p{N} _-]/gu, "").replaceAll(" ", "-")));

/** What is wrong with a link to a file or a heading, or null. */
export function localProblem(root, doc, link) {
  const [path, anchor] = link.split("#");
  const target = path ? join(root, dirname(doc), decodeURIComponent(path)) : join(root, doc);
  if (!existsSync(target)) return "no such file";
  if (anchor && target.endsWith(".md") && !anchorsIn(readFileSync(target, "utf8")).has(anchor)) return "no such heading";
  return null;
}

async function status(url) {
  for (let left = 2; ; left--) {
    try {
      const res = await fetch(url, { headers: { "user-agent": "Mozilla/5.0 (link check)" }, signal: AbortSignal.timeout(20_000) });
      await res.body?.cancel();
      if (res.status < 500 || !left) return res.status;
    } catch (e) {
      if (!left) return e.cause?.code ?? e.name;
    }
  }
}

async function main(offline) {
  const web = new Map();
  let [local, bad] = [0, 0];
  const report = (kind, link, docs, why) => console.log(`${kind.padEnd(9)} ${link} (${docs}): ${why}`);
  for (const doc of DOCS) {
    for (const link of linksIn(readFileSync(join(ROOT, doc), "utf8"))) {
      if (/^https?:/.test(link)) web.set(link, [...(web.get(link) ?? []), relative(ROOT, join(ROOT, doc)).replaceAll("\\", "/")]);
      else {
        local++;
        const why = localProblem(ROOT, doc, link);
        if (why) { bad++; report("DEAD", link, doc, why); }
      }
    }
  }
  console.log(`files and headings: ${local} links in ${DOCS.length} documents`);
  if (!offline) {
    const count = { ok: 0, own: 0, refused: 0 };
    const queue = [...web];
    await Promise.all(Array.from({ length: 8 }, async () => {
      for (let next; (next = queue.shift()); ) {
        const [url, docs] = next;
        const code = await status(url);
        if (code >= 200 && code < 400) count.ok++;
        else if (url.startsWith(OWN)) { count.own++; report("private", url, docs, `${code} until the repo is public`); }
        else if (REFUSED.includes(code)) { count.refused++; report("by hand", url, docs, `${code}, the site refuses automated requests`); }
        else { bad++; report("DEAD", url, docs, code); }
      }
    }));
    console.log(`web: ${web.size} addresses, ${count.ok} open, ${count.own} in our private repo, ${count.refused} to be opened by hand`);
  }
  console.log(bad ? `check-links: ${bad} dead link(s)` : "check-links: OK, no dead link");
  return bad ? 1 : 0;
}

if (import.meta.main) process.exitCode = await main(process.argv.includes("--offline"));
