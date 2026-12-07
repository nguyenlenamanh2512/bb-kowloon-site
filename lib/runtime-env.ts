import "server-only";
import { getCloudflareContext } from "@opennextjs/cloudflare";

// Null under `next dev`/`next start` (Docker): callers then fall back to the file store.
function cloudflareEnv(): Partial<CloudflareEnv> | null {
  try {
    return getCloudflareContext().env;
  } catch {
    return null;
  }
}

export async function getD1Binding() {
  return cloudflareEnv()?.DB ?? null;
}

export async function getR2Binding() {
  return cloudflareEnv()?.BUCKET ?? null;
}
