// Checks the repo before a commit: no secret keys, no .env files, no hype words, no stray planning files.
// Command: npm run check-repo
// Proves: the files in the repo hold no Stellar secret key and no .env file, and the docs keep to plain words.
//
//   node scripts/check-repo.mjs            every file git tracks, plus new files it does not ignore
//   node scripts/check-repo.mjs --staged   what is about to be committed (.githooks/pre-commit)
//   node scripts/check-repo.mjs --history  every version of every file in git, on all branches, and the commit
//                                          messages: secret keys and .env files only. For the first push
//   node scripts/check-repo.mjs --final    also refuses open to-do marks, for the submission
//
// It only reads. It never prints the secret it found, only where it is.

import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

// A secret seed is 56 characters of base32: a fixed first byte, the key and a CRC16 checksum. Looks from every S,
// so that a seed inside a longer run of letters is found too. The checksum tells a seed from other text.
const SEED = /(?=(S[A-D][A-Z2-7]{54}))/g;
const BASE32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

function isSeed(text) {
  const bits = [...text].map((c) => BASE32.indexOf(c).toString(2).padStart(5, "0")).join("");
  const bytes = bits.match(/.{8}/g).map((b) => parseInt(b, 2));
  let crc = 0;
  for (const byte of bytes.slice(0, 33)) {
    crc ^= byte << 8;
    for (let i = 0; i < 8; i++) crc = ((crc << 1) ^ (crc & 0x8000 ? 0x1021 : 0)) & 0xffff;
  }
  return bytes[33] === (crc & 0xff) && bytes[34] === crc >> 8;
}
const hasSeed = (line) => [...line.matchAll(SEED)].some((m) => isSeed(m[1]));
const HYPE = /\b(seamless(?:ly)?|robust(?:ly|ness)?|revolutionary|guaranteed|game[- ]chang(?:ing|er)|cutting[- ]edge)\b/i;
const OPEN = "TODO" + "(M5)"; // in two parts, so that this file does not find itself

const baseName = (path) => path.split("/").at(-1);
const isEnvFile = (path) => /^\.env/i.test(baseName(path)) && baseName(path) !== ".env.example";
const isPlanningFile = (path) => /^(HANDOFF|PLAN)/.test(baseName(path)) && !/^docs\/(internal\/)?[^/]+$/.test(path);
const isPublicDoc = (path) => path === "README.md" || path === "JUDGES.md" || (/^docs\/[^/]+\.md$/.test(path) && path !== "docs/DECISIONS.md");

/**
 * Every problem in one file, as "path:line: what is wrong".
 * @param {string} path Relative to the repo root, with forward slashes.
 * @param {() => string} read Gives the content. Not called for a file that is refused by its name.
 * @param {{ final?: boolean }} [options]
 */
export function checkFile(path, read, { final = false } = {}) {
  if (isEnvFile(path)) return [`${path}: an .env file must not be in the repo (only .env.example may)`];
  const problems = [];
  if (isPlanningFile(path)) problems.push(`${path}: planning files belong in docs/ or docs/internal/`);
  read().split("\n").forEach((line, i) => {
    const at = `${path}:${i + 1}`;
    if (hasSeed(line)) problems.push(`${at}: a Stellar secret key`);
    const hype = isPublicDoc(path) && HYPE.exec(line);
    if (hype) problems.push(`${at}: hype word "${hype[1]}"`);
    if (final && line.includes(OPEN)) problems.push(`${at}: ${OPEN} is still open`);
  });
  return problems;
}

const git = (root, ...args) => execFileSync("git", args, { cwd: root, encoding: "utf8", maxBuffer: 512 * 1024 * 1024 });
const names = (text) => text.split("\0").filter(Boolean);

/** Checks a repo. `staged` reads the content from git's index, which is what a commit would contain. */
export function checkRepo({ root = ROOT, staged = false, final = false } = {}) {
  const paths = staged
    ? names(git(root, "diff", "--cached", "--name-only", "--diff-filter=ACMRT", "-z"))
    : names(git(root, "ls-files", "--cached", "--others", "--exclude-standard", "-z"));
  const read = (path) => {
    if (staged) return git(root, "show", `:${path}`);
    try {
      return readFileSync(join(root, path), "utf8");
    } catch (e) {
      if (e.code === "ENOENT") return ""; // deleted, and the deletion is not committed yet
      throw e;
    }
  };
  const unique = [...new Set(paths)];
  return { files: unique.length, problems: unique.flatMap((path) => checkFile(path, () => read(path), { final })) };
}

/** Looks for secret keys and .env files in everything git has ever committed, on every branch, tag and stash. */
export function checkHistory({ root = ROOT } = {}) {
  const problems = [];
  const paths = new Map(); // object id -> path
  for (const line of git(root, "rev-list", "--objects", "--all").split("\n").filter(Boolean)) {
    const [id, path] = [line.slice(0, 40), line.slice(41)];
    paths.set(id, path);
  }
  // Git lists a content once, under one of its names, so the names are read from the commits instead.
  for (const path of new Set(names(git(root, "log", "--all", "-m", "--root", "--format=", "--name-only", "-z")).map((p) => p.trim()))) {
    if (isEnvFile(path)) problems.push(`${path}: an .env file was committed`);
  }
  // "<id> <type> <size>\n<content>\n" for each object. Read as bytes, because sizes are in bytes.
  const out = execFileSync("git", ["cat-file", "--batch"], { cwd: root, input: [...paths.keys()].join("\n"), maxBuffer: 1024 * 1024 * 1024 });
  let files = 0;
  for (let at = 0; at < out.length; ) {
    const end = out.indexOf(10, at);
    const [id, type, size] = out.toString("latin1", at, end).split(" ");
    const from = end + 1;
    at = from + Number(size) + 1;
    if (type === "tree") continue;
    if (type === "blob") files++;
    if (hasSeed(out.toString("latin1", from, from + Number(size)))) problems.push(`${type} ${id.slice(0, 12)} ${paths.get(id)}: a Stellar secret key`);
  }
  return { files, problems };
}

if (import.meta.main) {
  try {
    const { values } = parseArgs({ options: { staged: { type: "boolean" }, final: { type: "boolean" }, history: { type: "boolean" } } });
    if (values.history) {
      const { files, problems } = checkHistory();
      for (const p of problems) console.error(p);
      console.log(problems.length ? `check-repo --history: ${problems.length} problem(s)` : `check-repo --history: OK (${files} file versions)`);
      process.exit(problems.length ? 1 : 0);
    }
    const { files, problems } = checkRepo(values);
    for (const p of problems) console.error(p);
    console.log(problems.length ? `check-repo: ${problems.length} problem(s) in ${files} files` : `check-repo: OK (${files} files)`);
    process.exitCode = problems.length ? 1 : 0;
  } catch (e) {
    console.error(`check-repo: ${e.message}`);
    process.exitCode = 2;
  }
}
