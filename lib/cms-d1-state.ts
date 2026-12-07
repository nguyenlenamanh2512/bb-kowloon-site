// The CMS keeps its whole state as one JSON document. On Cloudflare it lives in
// a single D1 row; `revision` stops two Worker isolates from overwriting each
// other's changes (compare-and-swap). Schema: migrations/0001_cms.sql.
// shortcut: D1 caps a row at ~2 MB; move posts to their own table if cms-data.json grows past ~1 MB.

export class CmsWriteConflictError extends Error {
  constructor() {
    super("The content was changed by another request. Please try again.");
    this.name = "CmsWriteConflictError";
  }
}

export type StoredState<T> = { value: T; revision: number };

export async function readState<T>(db: D1Database, key: string): Promise<StoredState<T> | null> {
  const row = await db
    .prepare("SELECT json, revision FROM cms_state WHERE key = ?")
    .bind(key)
    .first<{ json: string; revision: number }>();
  return row ? { value: JSON.parse(row.json) as T, revision: row.revision } : null;
}

/**
 * Saves `value` if the row is still at `revision` (null = row must not exist yet).
 * Returns the new revision, or throws CmsWriteConflictError if someone else wrote first.
 */
export async function writeState(
  db: D1Database,
  key: string,
  value: unknown,
  revision: number | null,
): Promise<number> {
  const json = JSON.stringify(value);
  const now = new Date().toISOString();
  const result = revision === null
    ? await db
        .prepare(
          "INSERT INTO cms_state (key, json, revision, updated_at) VALUES (?, ?, 1, ?) ON CONFLICT(key) DO NOTHING",
        )
        .bind(key, json, now)
        .run()
    : await db
        .prepare(
          "UPDATE cms_state SET json = ?, revision = revision + 1, updated_at = ? WHERE key = ? AND revision = ?",
        )
        .bind(json, now, key, revision)
        .run();
  if (result.meta.changes !== 1) throw new CmsWriteConflictError();
  return (revision ?? 0) + 1;
}

export type AuthAuditEvent = {
  timestamp: string;
  outcome: "success" | "invalid" | "locked";
  username: string;
  ipAddress: string;
  userAgent: string;
};

export async function appendAuthAudit(db: D1Database, event: AuthAuditEvent) {
  await db
    .prepare(
      "INSERT INTO auth_audit (timestamp, outcome, username, ip_address, user_agent) VALUES (?, ?, ?, ?, ?)",
    )
    .bind(event.timestamp, event.outcome, event.username, event.ipAddress, event.userAgent)
    .run();
}
