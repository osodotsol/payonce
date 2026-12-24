// Report headers. Every script and every report says when it ran (UTC), how to run it again and what
// it proves. evidence/README.md is generated from these headers.
//
// A script carries its own header as comment lines near the top:
//   // Command: node scripts/live/smoke-classic.mjs
//   // Proves: A classic payment lands once; the same key again sends nothing.

import { readFileSync } from "node:fs";

/** @param {{ command: string, proves: string, date?: string }} o */
export function makeHeader({ command, proves, date = new Date().toISOString() }) {
  return { date, command, proves };
}

/** The header as it is printed at the start of a script's output. */
export function headerLines(h) {
  return [`date (UTC): ${h.date}`, `command: ${h.command}`, `proves: ${h.proves}`];
}

/** The header as it appears at the top of a markdown report. */
export function headerMarkdown(h) {
  return [`- Date (UTC): ${h.date}`, `- Command: \`${h.command}\``, `- Proves: ${h.proves}`].join("\n");
}

/** Reads `// Command:` and `// Proves:` from a script's source. Missing lines come back undefined. */
export function scriptHeader(file) {
  let text = "";
  try {
    text = readFileSync(file, "utf8");
  } catch {
    return {};
  }
  const line = (name) => new RegExp(`^// ${name}:\\s*(.+)$`, "m").exec(text)?.[1]?.trim();
  return { command: line("Command"), proves: line("Proves") };
}
