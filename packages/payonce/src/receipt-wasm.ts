import { readFileSync } from "node:fs";

/** The receipt contract. This file sits one folder below the package, like the built CLI, so that one path fits both. */
export const bundledWasm = (): Uint8Array => readFileSync(new URL("../assets/receipt.wasm", import.meta.url));
