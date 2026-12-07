import "server-only";

type AppCloudflareEnv = {
  DB?: D1Database;
  BUCKET?: R2Bucket;
};

let cloudflareEnvPromise: Promise<AppCloudflareEnv | null> | undefined;

async function loadCloudflareEnv(): Promise<AppCloudflareEnv | null> {
  try {
    // The Node/Docker build swaps this module for an empty shim (next.config.ts).
    const cloudflare = await import("cloudflare:workers");
    return cloudflare.env as unknown as AppCloudflareEnv;
  } catch {
    return null;
  }
}

function getCloudflareEnv() {
  cloudflareEnvPromise ??= loadCloudflareEnv();
  return cloudflareEnvPromise;
}

/** Cloudflare D1 binding, or null when running on Node/Docker (file storage). */
export async function getD1Binding() {
  return (await getCloudflareEnv())?.DB ?? null;
}

/** Cloudflare R2 binding for uploaded media, or null on Node/Docker. */
export async function getR2Binding() {
  return (await getCloudflareEnv())?.BUCKET ?? null;
}
