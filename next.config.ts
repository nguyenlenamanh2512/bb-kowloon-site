import type { NextConfig } from "next";
import { initOpenNextCloudflareForDev } from "@opennextjs/cloudflare";

const nextConfig: NextConfig = {
  // Minimal self-contained Node.js server for Docker; OpenNext also builds from it.
  output: "standalone",
  distDir: process.env.NEXT_DIST_DIR || ".next",
  experimental: {
    serverActions: {
      // Worker isolates have 128 MB; the body is buffered and copied while parsing.
      bodySizeLimit: "32mb",
    },
  },
};

// Gives `next dev` the D1/R2 bindings from wrangler.jsonc (local Miniflare state).
if (process.env.NODE_ENV === "development") initOpenNextCloudflareForDev();

export default nextConfig;
