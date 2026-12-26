// node --import this: "payonce" is the build that the tests made, not dist/, which may be old or missing.

import { registerHooks } from "node:module";

const built = (file) => new URL(`../../.test-build/${file}.js`, import.meta.url).href;
const urls = { payonce: built("index"), "payonce/agent": built("agent"), "payonce/check-account": built("check-account") };
registerHooks({ resolve: (name, context, next) => (Object.hasOwn(urls, name) ? { url: urls[name], shortCircuit: true } : next(name, context)) });
