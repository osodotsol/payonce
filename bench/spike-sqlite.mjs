// Feasibility spike (M0, D5): node:sqlite unique-key insert race.
// Run: node bench/spike-sqlite.mjs
// Result is written to evidence/spike-sqlite.md by the operator (stdout is the report).
// Command: node bench/spike-sqlite.mjs
// Proves: Four processes race one key in node:sqlite; exactly one wins.

import { DatabaseSync } from "node:sqlite";
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { headerLines, makeHeader, scriptHeader } from "../chaos/header.mjs";

const own = scriptHeader(fileURLToPath(import.meta.url));
headerLines(makeHeader({ command: own.command, proves: own.proves })).forEach((line) => console.log(line));

const WORKERS = 4;
const KEY = "spike-key-001";

function open(dbPath) {
  const db = new DatabaseSync(dbPath);
  db.exec("PRAGMA busy_timeout = 5000");
  db.exec(`
    CREATE TABLE IF NOT EXISTS intents (
      key TEXT PRIMARY KEY,
      business_key TEXT NOT NULL,
      to_addr TEXT NOT NULL,
      amount TEXT NOT NULL
    )
  `);
  return db;
}

function tryInsert(db, key, to, amount) {
  try {
    db.prepare("INSERT INTO intents (key, business_key, to_addr, amount) VALUES (?, ?, ?, ?)").run(
      key,
      "spike:business-key",
      to,
      amount,
    );
    return { ok: true };
  } catch (e) {
    return { ok: false, code: e.code ?? e.errcode ?? "UNKNOWN", message: String(e.message).slice(0, 120) };
  }
}

// Worker mode: one process, one connection, tries the same key.
if (process.argv[2] === "--worker") {
  const db = open(process.argv[3]);
  const res = tryInsert(db, KEY, "GPAYEE", "10000000");
  db.close();
  process.stdout.write(JSON.stringify(res));
  process.exit(res.ok ? 0 : 2);
}

const dir = mkdtempSync(join(tmpdir(), "payonce-sqlite-spike-"));
const dbPath = join(dir, "spike.sqlite");

console.log(`# Spike: node:sqlite unique-key race`);
console.log(`node ${process.version}`);
console.log(`database: temporary file (deleted after the run)\n`);

// 1. Two connections in one process, same key: the second must fail.
{
  const a = open(dbPath);
  const b = open(dbPath);
  const first = tryInsert(a, KEY, "GPAYEE", "10000000");
  const second = tryInsert(b, KEY, "GOTHER", "20000000");
  const count = a.prepare("SELECT COUNT(*) AS c FROM intents WHERE key = ?").get(KEY).c;
  console.log(`## Same process, two connections`);
  console.log(`first insert:  ${JSON.stringify(first)}`);
  console.log(`second insert: ${JSON.stringify(second)}`);
  console.log(`rows for key:  ${count}`);
  console.log(`result: ${first.ok && !second.ok && count === 1 ? "PASS" : "FAIL"} (exactly one insert through)\n`);
  a.close();
  b.close();
  const cleanup = open(dbPath);
  cleanup.exec("DELETE FROM intents");
  cleanup.close();
}

// 2. Four separate processes race on the same key, started together.
{
  const self = fileURLToPath(import.meta.url);
  const runs = Array.from({ length: WORKERS }, () => {
    const child = spawn(process.execPath, [self, "--worker", dbPath], { stdio: ["ignore", "pipe", "pipe"] });
    let out = "";
    child.stdout.on("data", (d) => (out += d));
    const done = new Promise((resolve) => child.on("close", (code) => resolve({ code, out })));
    return done;
  });
  const settled = await Promise.all(runs);
  const wins = settled.filter((r) => r.code === 0).length;
  const losses = settled.filter((r) => r.code === 2).length;
  const codes = [...new Set(settled.filter((r) => r.code !== 0).map((r) => JSON.parse(r.out || "{}").code))];

  const db = open(dbPath);
  const rows = db.prepare("SELECT COUNT(*) AS c FROM intents WHERE key = ?").get(KEY).c;
  db.close();

  console.log(`## ${WORKERS} separate processes racing on the same key`);
  console.log(`winners: ${wins}, losers: ${losses}, rows for key: ${rows}`);
  console.log(`loser error code(s): ${codes.join(", ") || "(none)"}`);
  console.log(`result: ${wins === 1 && losses === WORKERS - 1 && rows === 1 ? "PASS" : "FAIL"} (exactly one insert through)\n`);
}

rmSync(dir, { recursive: true, force: true });
