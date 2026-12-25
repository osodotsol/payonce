import { resolve } from "node:path";
import type { NextConfig } from "next";

const config: NextConfig = {
  // Every page is made at build time. Only the two routes in app/api/ need a server.
  trailingSlash: true,
  serverExternalPackages: ["payonce"],
  turbopack: { root: resolve(import.meta.dirname, "../..") },
  outputFileTracingRoot: resolve(import.meta.dirname, "../.."),
  poweredByHeader: false,
};
export default config;
