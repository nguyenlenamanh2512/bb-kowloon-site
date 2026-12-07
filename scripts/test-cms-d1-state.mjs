// Self-check for lib/cms-d1-state.ts against a local D1 (wrangler getPlatformProxy).
// Run: npm run test:d1
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { getPlatformProxy } from "wrangler";

import {
  appendAuthAudit,
  CmsWriteConflictError,
  readState,
  writeState,
} from "../lib/cms-d1-state.ts";

// In-memory D1 from the DB binding in wrangler.jsonc.
const proxy = await getPlatformProxy({ persist: false });

try {
  const db = proxy.env.DB;
  const schema = await readFile(new URL("../migrations/0001_cms.sql", import.meta.url), "utf8");
  for (const statement of schema.split(";").map((s) => s.replace(/--.*$/gm, "").trim()).filter(Boolean)) {
    await db.prepare(statement).run();
  }

  assert.equal(await readState(db, "cms"), null);

  // First insert succeeds, a second "first insert" (another isolate) is a conflict.
  assert.equal(await writeState(db, "cms", { posts: 1 }, null), 1);
  await assert.rejects(writeState(db, "cms", { posts: 99 }, null), CmsWriteConflictError);

  // Two writers read revision 1: the first wins, the second must be rejected.
  assert.equal(await writeState(db, "cms", { posts: 2 }, 1), 2);
  await assert.rejects(writeState(db, "cms", { posts: 3 }, 1), CmsWriteConflictError);
  assert.deepEqual(await readState(db, "cms"), { value: { posts: 2 }, revision: 2 });

  await appendAuthAudit(db, {
    timestamp: new Date().toISOString(),
    outcome: "invalid",
    username: "tester",
    ipAddress: "127.0.0.1",
    userAgent: "self-check",
  });
  const audit = await db.prepare("SELECT COUNT(*) AS n FROM auth_audit").first();
  assert.equal(audit.n, 1);

  console.log("cms-d1-state: all checks passed");
} finally {
  await proxy.dispose();
}
