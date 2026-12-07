// E2E test of the Worker (Server Actions posted as plain forms, like a browser without JS).
// Run: start `wrangler dev` (see README), then `npm run test:e2e`. Creates throwaway posts/accounts.
import { readFileSync } from "node:fs";
const BASE = process.env.BASE || "http://127.0.0.1:8787";
const vars = Object.fromEntries(readFileSync(process.argv[2] || ".dev.vars", "utf8").trim().split("\n").map((l) => l.split(/=(.*)/s).slice(0, 2)));
// Real Next.js names Server Actions by hash only; map export names to ids via the build manifest.
const ACTIONS = Object.fromEntries(Object.entries(JSON.parse(readFileSync(".next/server/server-reference-manifest.json", "utf8")).node).map(([id, v]) => [v.exportedName, id]));
const actionField = (name) => `$ACTION_ID_${ACTIONS[name]}`;
const ADMIN = { u: vars.CMS_BOOTSTRAP_USERNAME, p: vars.CMS_BOOTSTRAP_PASSWORD };
const run = Date.now().toString(36);
const NET = Math.floor(Math.random() * 250) + 1;
const results = [];
const check = (name, ok, detail = "") => { results.push({ ok, name, detail }); console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? "  — " + detail : ""}`); };

class Client {
  constructor(ip) { this.ip = ip.replace(/^10.0./, `10.${NET}.`); this.cookie = ""; }
  async req(path, init = {}) {
    const headers = { "x-forwarded-for": this.ip, "cf-connecting-ip": this.ip, ...(this.cookie ? { cookie: this.cookie } : {}), ...(init.headers || {}) };
    const r = await fetch(BASE + path, { ...init, headers, redirect: "manual" });
    for (const c of r.headers.getSetCookie()) {
      const [kv] = c.split(";");
      const [k, v] = kv.split("=");
      if (k === "bbk_session") this.cookie = v ? `bbk_session=${v}` : "";
      if (/max-age=0|expires=thu, 01 jan 1970/i.test(c) && k === "bbk_session") this.cookie = "";
    }
    const body = (r.headers.get("content-type") || "").includes("text") ? await r.text() : "";
    return { status: r.status, location: r.headers.get("location") || "", body };
  }
  get(path) { return this.req(path); }
  // Submit the form on `page` that carries the hidden field of Server Action `name`.
  async action(page, name, fields, files = {}) {
    const html = (await this.get(page)).body;
    if (!ACTIONS[name] || !html.includes(`name="${actionField(name)}"`)) throw new Error(`action ${name} not found on ${page}`);
    const fd = new FormData();
    fd.append(actionField(name), "");
    for (const [k, v] of Object.entries(fields)) fd.append(k, v);
    for (const [k, list] of Object.entries(files)) for (const f of [].concat(list)) fd.append(k, f);
    return this.req(page, { method: "POST", body: fd });
  }
  login(u, p, returnTo = "/admin", page = "/login") { return this.action(page, "loginAction", { username: u, password: p, returnTo }); }
}
const q = (loc, key) => new URL(loc, BASE).searchParams.get(key);
const postFields = (title, extra = {}) => ({
  title, summary: "E2E summary", type: "news", category: "E2E", publishedAt: "2026-12-07", status: "published",
  blocksJson: JSON.stringify([{ id: "b1", type: "paragraph", text: "E2E body" }]), ...extra,
});
const jpeg = (bytes, name = "big.jpg", type = "image/jpeg") => new File([new Uint8Array(bytes)], name, { type });

// ---------- Admin login ----------
const admin = new Client("10.0.0.1");
let r = await admin.login(ADMIN.u, ADMIN.p);
check("Admin đăng nhập đúng → về /admin", r.status === 303 && r.location.endsWith("/admin") && !!admin.cookie, `${r.status} ${r.location}`);

// ---------- Create a User-group account ----------
const viewerName = `viewer${run}`, viewerPass = `Viewer-Pass-${run}-xyz`;
r = await admin.action("/admin/users", "createUserAction", { username: viewerName, displayName: "E2E Viewer", password: viewerPass, group: "User" });
check("Admin tạo tài khoản nhóm User", q(r.location, "message") === "created", r.location);
r = await admin.action("/admin/users", "createUserAction", { username: `short${run}`, displayName: "Short", password: "short", group: "User" });
check("Mật khẩu < 12 ký tự bị từ chối", /12 characters/.test(q(r.location, "error") || ""), q(r.location, "error"));
r = await admin.action("/admin/users", "createUserAction", { username: viewerName, displayName: "Dup", password: viewerPass, group: "User" });
check("Trùng username bị từ chối", /already exists/.test(q(r.location, "error") || ""), q(r.location, "error"));

// ---------- User group is read-only ----------
const viewer = new Client("10.0.0.2");
r = await viewer.login(viewerName, viewerPass);
check("User đăng nhập được", r.status === 303 && !!viewer.cookie, r.location);
r = await viewer.get("/admin");
check("User xem được /admin", r.status === 200 && /Content library/.test(r.body));
check("User không thấy nút Create content / Delete", !/href="\/admin\/posts\/new"/.test(r.body) && !r.body.includes(actionField("deletePostAction")));
for (const p of ["/admin/users", "/admin/posts/new"]) {
  r = await viewer.get(p);
  check(`User mở ${p} bị chặn`, r.status >= 300 && r.status < 400 && /read-only/.test(r.location), `${r.status} ${r.location}`);
}
// Forge admin-only actions using action ids taken from the admin's pages.
const adminPage = (await admin.get("/admin")).body;
const delId = actionField("deletePostAction");
const somePostId = adminPage.match(/name="id" value="([^"]+)"/)?.[1] || (adminPage.match(/<input type="hidden" name="id" value="([^"]+)"/) || [])[1];
const postsBefore = (await admin.get("/admin")).body.match(/<tr/g)?.length;
{
  const fd = new FormData(); fd.append(delId, ""); fd.append("id", somePostId || "x");
  r = await viewer.req("/admin", { method: "POST", body: fd });
}
const postsAfter = (await admin.get("/admin")).body.match(/<tr/g)?.length;
check("User gửi thẳng lệnh xoá bài → bị chặn, số bài giữ nguyên", /read-only/.test(r.location) && postsBefore === postsAfter, `${r.status} ${r.location} (${postsBefore}→${postsAfter})`);
const createId = actionField("createUserAction");
{
  const fd = new FormData(); fd.append(createId, "");
  for (const [k, v] of Object.entries({ username: `hack${run}`, displayName: "Hack", password: "Hack-Password-123", group: "Admin" })) fd.append(k, v);
  r = await viewer.req("/admin/users", { method: "POST", body: fd });
}
check("User gửi thẳng lệnh tạo Admin → bị chặn", /read-only/.test(r.location) && !(await admin.get("/admin/users")).body.includes(`hack${run}`), r.location);

// ---------- Session handling ----------
const forged = new Client("10.0.0.9"); forged.cookie = viewer.cookie.replace(/.$/, (c) => (c === "A" ? "B" : "A"));
r = await forged.get("/admin");
check("Cookie bị sửa → coi như chưa đăng nhập", r.status === 307 && /\/login/.test(r.location), `${r.status} ${r.location}`);
r = await new Client("10.0.0.10").login(ADMIN.u, ADMIN.p, "//evil.example/x");
check("returnTo=//evil.example bị đổi thành /admin", r.location.endsWith("/admin"), r.location);
for (const evil of ["/\\evil.example/x", "/\t/evil.example", "/%5Cevil.example", "javascript:alert(1)"]) {
  r = await new Client("10.0.0.12").login(ADMIN.u, ADMIN.p, evil);
  check(`returnTo=${JSON.stringify(evil)} không rời khỏi site`, new URL(r.location, BASE).origin === BASE, r.location);
}
r = await new Client("10.0.0.11").login(ADMIN.u, ADMIN.p, "/projects");
check("returnTo=/projects được giữ", r.location.endsWith("/projects"), r.location);

// ---------- Login lockout ----------
const attacker = new Client("10.0.0.3");
let last;
for (let i = 1; i <= 5; i++) last = await attacker.login(viewerName, "wrong-password-xx");
r = await attacker.login(viewerName, "wrong-password-xx");
check("Sai 4 lần → invalid, lần 5 → locked", q(last.location, "error") === "locked", `lần 5: ${q(last.location, "error")}`);
r = await attacker.login(viewerName, viewerPass);
check("Đang bị khoá thì mật khẩu đúng cũng bị chặn", q(r.location, "error") === "locked" && !attacker.cookie, r.location);
r = await new Client("10.0.0.4").login(viewerName, viewerPass);
check("Khoá theo tài khoản+IP: người ở IP khác không làm khoá được chủ tài khoản", r.status === 303 && r.location.endsWith("/admin"), r.location);
r = await new Client("10.0.0.3").login(ADMIN.u, ADMIN.p);
check("Khoá theo IP: tài khoản khác từ IP bị khoá cũng bị chặn", q(r.location, "error") === "locked", r.location);
r = await new Client("10.0.0.5").login(ADMIN.u, ADMIN.p);
check("Admin từ IP khác vẫn đăng nhập được", r.status === 303 && r.location.endsWith("/admin"), r.location);

// ---------- Uploads ----------
r = await admin.action("/admin/posts/new", "savePostAction", postFields(`E2E 7.9MB ${run}`, { featuredImageAlt: "big" }), { featuredImageUpload: jpeg(7.9 * 1024 * 1024) });
check("Upload ảnh 7,9 MB thành công", q(r.location, "message") === "created", `${r.status} ${r.location}`);
let created = (await admin.get(`/projects/e2e-7-9mb-${run}`)).body.match(/\/media\/[0-9]+-[a-f0-9-]+\.jpg/);
if (created) {
  const img = await fetch(BASE + created[0]);
  const size = (await img.arrayBuffer()).byteLength;
  check("Ảnh 7,9 MB đọc lại đúng kích thước", img.status === 200 && size === Math.floor(7.9 * 1024 * 1024), `${img.status} ${size} B`);
} else check("Ảnh 7,9 MB đọc lại đúng kích thước", false, "không thấy ảnh trên trang bài");
r = await admin.action("/admin/posts/new", "savePostAction", postFields(`E2E 8.5MB ${run}`, { featuredImageAlt: "big" }), { featuredImageUpload: jpeg(8.5 * 1024 * 1024) });
check("Ảnh 8,5 MB bị từ chối", /8 MB/.test(q(r.location, "error") || ""), q(r.location, "error") || `${r.status} ${r.location}`);
r = await admin.action("/admin/posts/new", "savePostAction", postFields(`E2E txt ${run}`, { featuredImageAlt: "x" }), { featuredImageUpload: jpeg(100, "a.txt", "text/plain") });
check("File .txt bị từ chối", /Only JPG/.test(q(r.location, "error") || ""), q(r.location, "error"));
const many = Array.from({ length: 6 }, (_, i) => jpeg(5 * 1024 * 1024, `s${i}.jpg`));
r = await admin.action("/admin/posts/new", "savePostAction", postFields(`E2E slideshow ${run}`, {
  blocksJson: JSON.stringify([{ id: "s1", type: "slideshow", images: [] }]),
}), { "slideshowUpload:s1": many });
check("Slideshow 6 ảnh × 5 MB (30 MB một lần gửi)", q(r.location, "message") === "created", `${r.status} ${r.location}`);
r = await admin.get(`/projects/e2e-slideshow-${run}`);
check("Slideshow hiển thị đủ 6 ảnh", new Set(r.body.match(/\/media\/[0-9]+-[a-f0-9-]+\.jpg/g) || []).size === 6);

// ---------- Validation, draft ----------
r = await admin.action("/admin/posts/new", "savePostAction", postFields("", {}));
check("Thiếu tiêu đề bị từ chối", /title is required/.test(q(r.location, "error") || ""), q(r.location, "error"));
r = await admin.action("/admin/posts/new", "savePostAction", postFields(`E2E draft ${run}`, { status: "draft" }));
check("Lưu bài nháp", q(r.location, "message") === "created", r.location);
r = await admin.get(`/projects/e2e-draft-${run}`);
check("Bài nháp không xem được ngoài site (404)", r.status === 404, String(r.status));
check("Bài nháp không có trong /projects", !(await admin.get("/projects")).body.includes(`E2E draft ${run}`));
r = await admin.action("/admin/posts/new", "savePostAction", postFields(`E2E XSS ${run}`, {
  blocksJson: JSON.stringify([{ id: "x1", type: "paragraph", text: "x", html: '<p>ok<script>alert(1)</script><img src=x onerror=alert(2)></p>' }]),
}));
r = await admin.get(`/projects/e2e-xss-${run}`);
check("HTML độc hại trong bài bị lọc", r.status === 200 && !/<script>alert|onerror=/.test(r.body), String(r.status));

// ---------- Changing a password ends sessions issued before ----------
{
  const before = (await viewer.get("/admin")).status;
  const page = (await admin.get("/admin/users")).body;
  const viewerId = page.match(new RegExp(`<option value="([^"]+)">E2E Viewer(?:<!-- -->)? \\(@(?:<!-- -->)?${viewerName}(?:<!-- -->)?\\)`))[1];
  const newPass = `Changed-Pass-${run}-xyz`;
  r = await admin.action("/admin/users", "updateUserPasswordAction", { userId: viewerId, password: newPass, passwordConfirmation: newPass });
  const after = await viewer.get("/admin");
  check("Đổi mật khẩu → phiên cũ của người đó mất hiệu lực", before === 200 && q(r.location, "message") === "password-updated" && after.status === 307 && /login/.test(after.location), `${before} → ${r.location} → ${after.status}`);
  r = await new Client("10.0.0.13").login(viewerName, newPass);
  check("Đăng nhập bằng mật khẩu mới được", r.status === 303 && r.location.endsWith("/admin"), r.location);
}

// ---------- Deleting a logged-in user kills their session; logout ----------
const viewer2Name = `viewer2${run}`;
await admin.action("/admin/users", "createUserAction", { username: viewer2Name, displayName: "E2E Viewer 2", password: viewerPass, group: "User" });
const v2 = new Client("10.0.0.6");
await v2.login(viewer2Name, viewerPass);
const uPage = (await admin.get("/admin/users")).body;
const list = uPage.slice(uPage.indexOf("Existing accounts")); const v2At = list.indexOf(viewer2Name);
const v2Id = list.slice(v2At).match(/name="id" value="([^"]+)"/)[1];
r = await admin.action("/admin/users", "deleteUserAction", { id: v2Id });
check("Admin xoá tài khoản", q(r.location, "message") === "deleted" && !(await admin.get("/admin/users")).body.includes(viewer2Name), r.location);
r = await v2.get("/admin");
check("Xoá tài khoản đang đăng nhập → phiên của họ mất hiệu lực", r.status === 307 && /login/.test(r.location), `${r.status} ${r.location}`);
r = await admin.action("/admin", "logoutAction", {});
const after = await admin.get("/admin");
check("Đăng xuất → /admin chuyển về /login", after.status === 307 && /login/.test(after.location), `${r.location} → ${after.status}`);

const failed = results.filter((x) => !x.ok).length;
console.log(`\n${results.length - failed}/${results.length} PASS`);
process.exit(failed ? 1 : 0);
