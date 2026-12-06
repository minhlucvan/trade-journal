import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  transpilePackages: ["@luxalgo/journal-core", "@luxalgo/journal-importers"],
  serverExternalPackages: ["better-sqlite3"],
  // LOCAL PATCH (FinCAS): the middleware buffers a request body to clone it and TRUNCATES it
  // past this size (default 10 MB), so a notebook PDF (a base64 data URL, ~27 MB for a 20 MB
  // file) would arrive cut short. Route handlers themselves have no limit.
  experimental: { middlewareClientMaxBodySize: "64mb" },
  // Runtime journal files belong on the user's disk, never in a deployable bundle.
  outputFileTracingExcludes: {
    "/*": ["./data/**/*", "../../outputs/**/*", "../../.runtime-backup*/**/*"],
  },
};

export default nextConfig;
