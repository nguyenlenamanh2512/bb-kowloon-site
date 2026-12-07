// Copy data exported from the Docker site (cms_data volume) into D1 + R2.
// Usage: node scripts/import-to-cloudflare.mjs <export-dir> [--remote]
//   <export-dir> holds cms-data.json, optional auth-audit.log and uploads/.
// Without --remote it writes to the local state used by `npm run preview:cloudflare`.
// Replaces the CMS document in D1 (accounts, posts); R2 uploads keep their file names so /media/<name> URLs still work.
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const [dir, flag] = process.argv.slice(2);
if (!dir) throw new Error("Usage: node scripts/import-to-cloudflare.mjs <export-dir> [--remote]");
const target = flag === "--remote" ? ["--remote"] : ["--local", "--persist-to", ".wrangler/state"];

const raw = readFileSync(path.join(dir, "cms-data.json"), "utf8");
const cms = JSON.parse(raw);
if (!Array.isArray(cms.users) || !Array.isArray(cms.posts)) throw new Error("cms-data.json has no users/posts arrays");
const json = JSON.stringify(cms);
if (json.length > 1_900_000) throw new Error(`CMS document is ${json.length} bytes; D1 rows max out near 2 MB`);

const sql = (s) => `'${s.replaceAll("'", "''")}'`;
const now = new Date().toISOString();
// D1 caps one SQL statement at 100 KB, so the JSON goes in as appended chunks.
const chunks = json.match(/[\s\S]{1,80000}/g);
const statements = [
  `INSERT INTO cms_state (key, json, revision, updated_at) VALUES ('cms', ${sql(chunks[0])}, 1, ${sql(now)})
   ON CONFLICT(key) DO UPDATE SET json = excluded.json, revision = cms_state.revision + 1, updated_at = excluded.updated_at;`,
  ...chunks.slice(1).map((c) => `UPDATE cms_state SET json = json || ${sql(c)} WHERE key = 'cms';`),
];

const auditPath = path.join(dir, "auth-audit.log");
let auditCount = 0;
if (existsSync(auditPath)) {
  for (const line of readFileSync(auditPath, "utf8").split("\n").filter(Boolean)) {
    const e = JSON.parse(line);
    const [ts, outcome, user, ip, ua] = [e.timestamp, e.outcome, e.username, e.ipAddress, e.userAgent].map((v) => sql(String(v ?? "")));
    // Re-running the import must not duplicate log lines.
    statements.push(`INSERT INTO auth_audit (timestamp, outcome, username, ip_address, user_agent) SELECT ${ts}, ${outcome}, ${user}, ${ip}, ${ua}
      WHERE NOT EXISTS (SELECT 1 FROM auth_audit WHERE timestamp = ${ts} AND username = ${user} AND outcome = ${outcome});`);
    auditCount++;
  }
}

mkdirSync(".wrangler", { recursive: true });
writeFileSync(".wrangler/import.sql", statements.join("\n"));
// Run wrangler's JS entry directly (no shell), so arguments with spaces stay intact on Windows.
const wranglerBin = "node_modules/wrangler/bin/wrangler.js";
const wrangler = (args) => {
  const r = spawnSync(process.execPath, [wranglerBin, ...args], { stdio: "inherit" });
  if (r.status !== 0) throw new Error(`wrangler ${args.slice(0, 3).join(" ")} failed`);
};
wrangler(["d1", "execute", "bb-kowloon-cms", ...target, "--file", ".wrangler/import.sql", "--yes"]);

const types = { jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", gif: "image/gif", avif: "image/avif" };
const uploads = path.join(dir, "uploads");
const files = existsSync(uploads) ? readdirSync(uploads) : [];
for (const name of files) {
  const type = types[name.split(".").pop().toLowerCase()];
  if (!type || !/^[\w.-]+$/.test(name)) { console.warn(`skip ${name}`); continue; }
  wrangler(["r2", "object", "put", `bb-kowloon-media/uploads/${name}`, "--file", path.join(uploads, name), "--content-type", type, ...target]);
}

// Check: D1 holds a document of the length we sent (chunks all appended).
const check = spawnSync(process.execPath, [wranglerBin, "d1", "execute", "bb-kowloon-cms", ...target, "--json", "--command",
  "SELECT length(json) AS n FROM cms_state WHERE key = 'cms'"], { encoding: "utf8" });
const stored = JSON.parse(check.stdout)[0].results[0].n;
if (stored !== [...json].length) throw new Error(`D1 holds ${stored} chars, expected ${[...json].length}`); // SQLite counts code points
console.log(`Imported ${cms.users.length} users, ${cms.posts.length} posts, ${auditCount} audit lines, ${files.length} upload files.`);
