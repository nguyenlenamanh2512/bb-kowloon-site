import vinext from "vinext";
import { defineConfig } from "vite";
import { readExecutionProfile } from "./scripts/execution-profile.mjs";
import { sites } from "./build/sites-vite-plugin";

// Real D1 id comes from `wrangler d1 create bb-kowloon-cms`; set it as build variable
// CLOUDFLARE_D1_DATABASE_ID in Workers Builds. The placeholder is enough for local preview.
const LOCAL_PLACEHOLDER_DATABASE_ID = "00000000-0000-4000-8000-000000000000";

// macOS Seatbelt blocks FSEvents, so Codex previews need polling for HMR.
const isCodexSeatbeltSandbox = process.env.CODEX_SANDBOX === "seatbelt";
const managedLinux = readExecutionProfile() === "managed-linux";

const localBindingConfig = {
  name: "bb-kowloon",
  main: "vinext/server/fetch-handler",
  // >= 2025-04-01 fills process.env from vars/secrets (AUTH_SECRET, SITE_URL, CMS_BOOTSTRAP_*).
  compatibility_date: "2026-05-01",
  compatibility_flags: ["nodejs_compat"],
  observability: { enabled: true },
  // Runtime value for robots.txt/sitemap/metadata; the build-time env alone does not reach the Worker.
  vars: { SITE_URL: process.env.SITE_URL || "https://www.bbkowloon.com" },
  d1_databases: [
    {
      binding: "DB",
      database_name: "bb-kowloon-cms",
      database_id: process.env.CLOUDFLARE_D1_DATABASE_ID || LOCAL_PLACEHOLDER_DATABASE_ID,
    },
  ],
  r2_buckets: [{ binding: "BUCKET", bucket_name: "bb-kowloon-media" }],
};

export default defineConfig(async () => {
  // Use Miniflare's local Request.cf placeholder unless fetching is requested.
  process.env.CLOUDFLARE_CF_FETCH_ENABLED ??= "false";
  process.env.WRANGLER_SEND_METRICS ??= "false";

  // Keep Wrangler and Miniflare state project-local. These are non-secret tool
  // settings; application environment belongs in ignored `.env*` files.
  process.env.WRANGLER_WRITE_LOGS ??= "false";
  process.env.WRANGLER_LOG_PATH ??= ".wrangler/logs";
  process.env.WRANGLER_REGISTRY_PATH ??= ".wrangler/dev-registry";
  process.env.MINIFLARE_REGISTRY_PATH ??= ".wrangler/registry";

  // Wrangler snapshots its log path while the Cloudflare plugin is imported.
  const { cloudflare } = await import("@cloudflare/vite-plugin");

  return {
    server: {
      ...(managedLinux ? { host: "0.0.0.0", allowedHosts: ["terminal.local"] } : {}),
      ...(isCodexSeatbeltSandbox ? { watch: { useFsEvents: false, usePolling: true } } : {}),
    },
    plugins: [
      vinext(),
      sites({ mockAuth: !managedLinux }),
      cloudflare({
        viteEnvironment: { name: "rsc", childEnvironments: ["ssr"] },
        inspectorPort: false,
        config: localBindingConfig,
      }),
    ],
  };
});
