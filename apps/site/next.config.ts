import { resolve } from "node:path";
import type { NextConfig } from "next";

const config: NextConfig = {
  output: "export", // plain files: no server and no keys. The Lab (M4b) will need a server
  trailingSlash: true,
  serverExternalPackages: ["payonce"],
  turbopack: { root: resolve(import.meta.dirname, "../..") },
  poweredByHeader: false,
};
export default config;
