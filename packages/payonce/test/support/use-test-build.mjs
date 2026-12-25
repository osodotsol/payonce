// node --import this: "payonce" is the build that the tests made, not dist/, which may be old or missing.

import { registerHooks } from "node:module";

const url = new URL("../../.test-build/index.js", import.meta.url).href;
registerHooks({ resolve: (name, context, next) => (name === "payonce" ? { url, shortCircuit: true } : next(name, context)) });
