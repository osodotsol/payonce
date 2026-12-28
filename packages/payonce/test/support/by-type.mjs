// A vitest reporter: how many tests of each type passed, after vitest's own summary. scripts/stats.mjs reads these lines
// from the recorded output in evidence/runs/. Says nothing if only some of the files were run.

import { readdirSync } from "node:fs";
import { TYPES, judgeAttacks, shortName, typeOf } from "./test-types.mjs";

const ALL = readdirSync(new URL("../", import.meta.url)).filter((f) => f.endsWith(".test.ts")).length;

export default class ByType {
  onTestRunEnd(modules) {
    const tests = modules.flatMap((m) => [...m.children.allTests()].map((t) => ({ file: shortName(m.moduleId), name: t.name, state: t.result().state })));
    if (process.env.PAYONCE_ATTACKS) {
      const attacks = judgeAttacks(tests);
      console.log("\nSecurity Lab");
      for (const a of attacks) console.log(`${a.ok ? "ok  " : "FAIL"}  ${a.attack} (${a.file}.test.ts, ${a.passed} passed)`);
      const good = attacks.filter((a) => a.ok).length;
      console.log(`${good === attacks.length ? "SECURITY LAB OK" : "SECURITY LAB FAILED"}: ${good} of ${attacks.length} attacks held off`);
      if (good !== attacks.length) process.exitCode = 1;
      return;
    }
    if (modules.length !== ALL || tests.some((t) => t.state === "skipped")) return;
    console.log("\nTests by type");
    for (const type of Object.keys(TYPES)) {
      const own = tests.filter((t) => typeOf(t.file, t.name) === type);
      console.log(`type ${type}: ${own.filter((t) => t.state === "passed").length} passed of ${own.length}`);
    }
  }
}
