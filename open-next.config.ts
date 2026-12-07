import { defineCloudflareConfig } from "@opennextjs/cloudflare";

// No incremental cache needed: CMS pages are dynamic and read D1 directly.
export default defineCloudflareConfig();
