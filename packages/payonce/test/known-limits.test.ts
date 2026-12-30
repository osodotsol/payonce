// Known limits, found by the security review of 29 Dec 2026 and not fixed yet: docs/DECISIONS.md.
// A test here does not say that the behaviour is right. It shows it, so that the limit cannot be forgotten, and so that the
// test fails on the day it is fixed. F-66 and F-67 were here until 30 Dec; now they are regression tests in engine.test.ts.

import { expect, it } from "vitest";
import { intentKey } from "../src/index.js";

it("F-68: two business keys that are not well-formed Unicode can give the same payment key", () => {
  expect(intentKey("ns", "inv-\uD800")).toEqual(intentKey("ns", "inv-\uD801"));
});
