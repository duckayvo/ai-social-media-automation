// Phase 7 — security tests. Fake DB / mock only in this file; no real Meta/AI.
process.env.JWT_SECRET = "test-secret-phase7-at-least-32-characters-long";
process.env.APP_MODE = "development";
delete process.env.DATABASE_URL;
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import jwt from "jsonwebtoken";


const { validatePasswordPolicy, hashPassword } = await import("../src/utils/password.ts");
const { LoginGuard } = await import("../src/utils/loginGuard.ts");
const { assertProductionSecrets, isProduction } = await import("../src/config/env.ts");
const { hasPermission } = await import("../src/utils/rbac.ts");
const { validatePostInput } = await import("../src/modules/posts/postValidation.ts");
const { validateMediaUpload, sanitizeFileName } = await import("../src/modules/media/mediaValidation.ts");
const { validateAiBaseUrl, getAiConfig } = await import("../src/modules/ai/aiConfig.ts");
const { getMetaConfig } = await import("../src/modules/facebook/metaConfig.ts");
const { csvCell } = await import("../src/modules/analytics/analyticsLogic.ts");
const { pageToDto } = await import("../src/modules/facebook/facebook.service.ts");
const { mediaToDto } = await import("../src/modules/media/media.service.ts");
const { createApp } = await import("../src/app.ts");

const LIMITS = { maxImageBytes: 1024, maxVideoBytes: 4096 };
const PNG = Buffer.concat([Buffer.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a]), Buffer.alloc(24)]);

// --- password / login guard ---
test("chính sách mật khẩu: tối thiểu 10, chữ+số, tối đa 128", async () => {
  assert.throws(() => validatePasswordPolicy("abc123"), /10 ký tự/);
  assert.throws(() => validatePasswordPolicy("abcdefghij"), /chữ và số/);
  assert.throws(() => validatePasswordPolicy("a1".repeat(65)), /128/);
  await assert.rejects(() => hashPassword("short1"));
  assert.ok(await hashPassword("MatKhau12345"));
});
test("khoá đăng nhập sau 5 lần sai, mở lại sau thời gian khoá, thành công xoá đếm", () => {
  const g = new LoginGuard({ maxFailures: 5, lockMs: 900000 });
  const t0 = 1_000_000;
  for (let i = 0; i < 4; i++) g.recordFailure("1.2.3.4", "A@Example.com", t0);
  assert.equal(g.lockedForSeconds("1.2.3.4", "a@example.com", t0), 0);
  g.recordFailure("1.2.3.4", "a@example.com", t0);
  assert.ok(g.lockedForSeconds("1.2.3.4", "a@example.com", t0) > 0);
  assert.equal(g.lockedForSeconds("5.6.7.8", "a@example.com", t0), 0); // IP khác không bị khoá lây
  assert.equal(g.lockedForSeconds("1.2.3.4", "a@example.com", t0 + 900001), 0);
  g.recordFailure("1.2.3.4", "b@example.com", t0);
  g.recordSuccess("1.2.3.4", "b@example.com");
  for (let i = 0; i < 4; i++) g.recordFailure("1.2.3.4", "b@example.com", t0);
  assert.equal(g.lockedForSeconds("1.2.3.4", "b@example.com", t0), 0);
});

// --- production secret gate ---
test("production: NODE_ENV=production cũng kích hoạt kiểm tra secret", () => {
  assert.equal(isProduction({ NODE_ENV: "production" }), true);
  assert.throws(() => assertProductionSecrets({ NODE_ENV: "production" }), /Thiếu biến/);
});
test("production: placeholder, JWT ngắn, khoá sai độ dài, CORS * đều bị chặn", () => {
  const base = { APP_MODE: "production", DATABASE_URL: "postgresql://u:p@db:5432/x",
    JWT_SECRET: "x".repeat(40), TOKEN_ENCRYPTION_KEY: Buffer.alloc(32).toString("base64"),
    CORS_ORIGIN: "https://app.example.vn", MEDIA_STORAGE: "s3" };
  assert.doesNotThrow(() => assertProductionSecrets(base));
  assert.throws(() => assertProductionSecrets({ ...base, JWT_SECRET: "CHANGE_ME_" + "x".repeat(40) }), /placeholder/);
  assert.throws(() => assertProductionSecrets({ ...base, JWT_SECRET: "short" }), /32 ký tự/);
  assert.throws(() => assertProductionSecrets({ ...base, TOKEN_ENCRYPTION_KEY: Buffer.alloc(16).toString("base64") }), /32 byte/);
  assert.throws(() => assertProductionSecrets({ ...base, CORS_ORIGIN: "*" }), /CORS/);
  assert.throws(() => assertProductionSecrets({ ...base, MEDIA_STORAGE: "local" }), /MEDIA_STORAGE=s3/);
});

// --- RBAC privilege escalation ---
test("Viewer không có quyền ghi/đăng/kết nối/AI sinh nội dung", () => {
  for (const p of ["facebook:manage","content:create","content:edit","content:delete","content:schedule","content:publish","media:manage","ai:generate","ai:configure","users:manage","settings:manage"]) {
    assert.equal(hasPermission("VIEWER", p), false, p);
  }
});
test("Content Creator không đăng ngay, không quản lý Fanpage, không cấu hình AI", () => {
  assert.equal(hasPermission("CONTENT_CREATOR", "content:publish"), false);
  assert.equal(hasPermission("CONTENT_CREATOR", "facebook:manage"), false);
  assert.equal(hasPermission("CONTENT_CREATOR", "ai:configure"), false);
  assert.equal(hasPermission("CONTENT_CREATOR", "content:schedule"), true);
});
test("vai trò lạ không có quyền nào", () => {
  assert.equal(hasPermission("HACKER", "content:view"), false);
  assert.equal(hasPermission("", "analytics:view"), false);
});

// --- XSS / injection payloads stored as inert text ---
test("payload XSS trong nội dung bài được giữ nguyên dạng chữ (React escape khi hiển thị), link javascript bị chặn", () => {
  const payload = '<script>alert(1)</script><img src=x onerror=alert(2)>';
  const post = validatePostInput({ body: payload });
  assert.equal(post.body, payload); // lưu dạng chữ; frontend không dùng dangerouslySetInnerHTML
  assert.throws(() => validatePostInput({ body: "x", linkUrl: "javascript:alert(1)" }), /http/);
  assert.throws(() => validatePostInput({ body: "x", linkUrl: "data:text/html;base64,PHNjcmlwdD4=" }), /http/);
  assert.throws(() => validatePostInput({ body: "x", linkUrl: "https://user:pass@example.com/" }), /mật khẩu/);
});
test("CSV formula injection bị vô hiệu hoá", () => {
  assert.equal(csvCell("=HYPERLINK(\"http://evil\")"), "\"'=HYPERLINK(\"\"http://evil\"\")\"");
  assert.equal(csvCell("+2+2"), "\"'+2+2\"");
  assert.equal(csvCell("@SUM(A1)"), "\"'@SUM(A1)\"");
  assert.equal(csvCell("Bình thường"), "\"Bình thường\"");
});

// --- SSRF ---
test("AI_BASE_URL: chặn http công khai, IP nội bộ, credentials; cho https công khai + localhost dev", () => {
  assert.equal(validateAiBaseUrl("https://api.openai.com/v1"), "https://api.openai.com/v1");
  assert.equal(validateAiBaseUrl("http://api.openai.com/v1"), null);
  assert.equal(validateAiBaseUrl("https://169.254.169.254/latest/meta-data"), null);
  assert.equal(validateAiBaseUrl("https://10.0.0.5/v1"), null);
  assert.equal(validateAiBaseUrl("https://user:pass@api.openai.com/v1"), null);
  assert.equal(validateAiBaseUrl("http://localhost:11434/v1"), "http://localhost:11434/v1");
  assert.equal(getAiConfig({ AI_API_KEY: "sk-test", AI_BASE_URL: "https://192.168.1.1/v1" }), null);
});
test("Meta config: secret placeholder, version lạ, redirect http ở production đều coi như chưa cấu hình", () => {
  assert.equal(getMetaConfig({ META_APP_ID: "1", META_APP_SECRET: "CHANGE_ME_SECRET" }), null);
  assert.equal(getMetaConfig({ META_APP_ID: "1", META_APP_SECRET: "s3cret", META_GRAPH_API_VERSION: "../../evil" }), null);
  assert.equal(getMetaConfig({ META_APP_ID: "1", META_APP_SECRET: "s3cret", APP_MODE: "production",
    META_REDIRECT_URI: "http://app.example.vn/api/facebook/oauth/callback", FRONTEND_URL: "https://app.example.vn" }), null);
  assert.ok(getMetaConfig({ META_APP_ID: "1", META_APP_SECRET: "s3cret" }));
});

// --- upload attacks ---
test("upload độc: exe/script/SVG/HTML đổi tên, tên chứa path traversal đều bị chặn hoặc làm sạch", () => {
  const exe = Buffer.from([0x4d, 0x5a, 0x90, 0x00]);
  assert.throws(() => validateMediaUpload({ fileName: "anh.png", mimeType: "image/png", sizeBytes: exe.length, head: exe, limits: LIMITS }), /chữ ký/);
  assert.throws(() => validateMediaUpload({ fileName: "x.svg", mimeType: "image/svg+xml", sizeBytes: 10, head: Buffer.from("<svg onload"), limits: LIMITS }), /không được phép/);
  assert.throws(() => validateMediaUpload({ fileName: "x.html", mimeType: "text/html", sizeBytes: 10, head: Buffer.from("<html>"), limits: LIMITS }), /không được phép/);
  assert.throws(() => validateMediaUpload({ fileName: "anh.png", mimeType: "image/png", sizeBytes: 99999, head: PNG, limits: LIMITS }), /dung lượng/);
  assert.equal(sanitizeFileName("../../etc/passwd.png"), "passwd.png");
  assert.equal(sanitizeFileName("..\\..\\evil<script>.png"), "evil-script-.png");
});

// --- token never in DTOs ---
test("DTO Fanpage/media không chứa token, khoá lưu trữ hay secret", () => {
  const dto = pageToDto({ id: "r1", pageId: "123", name: "Page", pictureUrl: null, category: null,
    status: "CONNECTED", tasks: ["CREATE_CONTENT"], grantedPermissions: [], publishCapable: true,
    token: { ciphertext: "v1.secret-cipher" }, encryptedUserToken: "secret" });
  const json = JSON.stringify(dto);
  assert.ok(!json.includes("secret-cipher") && !json.includes("ciphertext") && !json.includes("token\""));
  const m = mediaToDto({ id: "m1", fileName: "a.png", mediaType: "IMAGE", mimeType: "image/png",
    sizeBytes: 10, storageKey: "org1/2026/12/uuid.png", checksum: "abc", folder: null, tags: [],
    createdAt: new Date(), width: 1, height: 1 });
  assert.ok(!JSON.stringify(m).includes("storageKey"));
});

// --- API smoke matrix (no DB, no Meta, no AI configured) ---
let server; let base;
const tokenFor = (role) => jwt.sign(
  { userId: "u1", organizationId: "org1", role, email: "a@example.com" },
  process.env.JWT_SECRET, { algorithm: "HS256", expiresIn: "5m" });
before(async () => {
  server = createApp().listen(0);
  await new Promise((r) => server.once("listening", r));
  base = "http://127.0.0.1:" + server.address().port;
});
after(() => server?.close());
const call = (path, { method = "GET", role, body, headers = {} } = {}) => fetch(base + path, {
  method, headers: { "Content-Type": "application/json",
    ...(role ? { Authorization: "Bearer " + tokenFor(role) } : {}), ...headers },
  body: body === undefined ? undefined : (typeof body === "string" ? body : JSON.stringify(body)),
});

test("smoke: health công khai, không lộ secret, header bảo mật có mặt", async () => {
  const res = await call("/api/health");
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.metaIntegration, "not_configured");
  assert.ok(!JSON.stringify(body).includes(process.env.JWT_SECRET));
  assert.equal(res.headers.get("x-content-type-options"), "nosniff");
  assert.match(res.headers.get("content-security-policy") ?? "", /default-src 'none'/);
  assert.equal(res.headers.get("x-powered-by"), null);
});
test("smoke: mọi module chưa đăng nhập đều 401", async () => {
  for (const p of ["/api/posts", "/api/media", "/api/facebook/pages", "/api/ai/status",
    "/api/schedules", "/api/analytics/overview", "/api/notifications", "/api/activity-logs", "/api/auth/me"]) {
    assert.equal((await call(p)).status, 401, p);
  }
});
test("smoke: JWT giả, JWT hết hạn, JWT sai thuật toán đều 401", async () => {
  const fake = await fetch(base + "/api/auth/me", { headers: { Authorization: "Bearer khong-phai-jwt" } });
  assert.equal(fake.status, 401);
  const expired = jwt.sign({ userId: "u", organizationId: "o", role: "ADMIN", email: "a@b.c" },
    process.env.JWT_SECRET, { algorithm: "HS256", expiresIn: "-1s" });
  assert.equal((await fetch(base + "/api/auth/me", { headers: { Authorization: "Bearer " + expired } })).status, 401);
  const wrongSecret = jwt.sign({ userId: "u", organizationId: "o", role: "SUPER_ADMIN", email: "a@b.c" },
    "ke-tan-cong-doan-secret-khac-hoan-toan-123", { algorithm: "HS256" });
  assert.equal((await fetch(base + "/api/auth/me", { headers: { Authorization: "Bearer " + wrongSecret } })).status, 401);
});
test("smoke: Viewer bị 403 ở hành động ghi, qua phân quyền đọc rồi 503 chưa DB", async () => {
  assert.equal((await call("/api/posts", { method: "POST", role: "VIEWER", body: { body: "x" } })).status, 403);
  assert.equal((await call("/api/posts/abc/publish-now", { method: "POST", role: "VIEWER", body: {} })).status, 403);
  assert.equal((await call("/api/facebook/oauth/start", { role: "VIEWER" })).status, 403);
  assert.equal((await call("/api/analytics/sync", { method: "POST", role: "VIEWER", body: {} })).status, 403);
  assert.equal((await call("/api/analytics/overview", { role: "VIEWER" })).status, 503);
});
test("smoke: Creator không đăng ngay (403), Admin đăng ngay qua phân quyền rồi 503 chưa DB", async () => {
  assert.equal((await call("/api/posts/abc/publish-now", { method: "POST", role: "CONTENT_CREATOR", body: {} })).status, 403);
  assert.equal((await call("/api/posts/abc/publish-now", { method: "POST", role: "ADMIN", body: {} })).status, 503);
});
test("smoke: chưa cấu hình Meta/AI trả 503 trung thực, không giả thành công", async () => {
  const fb = await call("/api/facebook/status", { role: "ADMIN" });
  assert.equal(fb.status, 503);
  assert.match((await fb.json()).error, /Chưa cấu hình Meta App/);
  const ai = await call("/api/ai/generate", { method: "POST", role: "ADMIN",
    body: { category: "sales", topic: "Giới thiệu sản phẩm thử", productInfo: "Thông tin do người dùng cung cấp", variantCount: 1 } });
  assert.equal(ai.status, 503);
});
test("smoke: JSON hỏng 400, payload quá lớn 413, route lạ 404 tiếng Việt", async () => {
  assert.equal((await call("/api/auth/login", { method: "POST", body: "{hong" })).status, 400);
  const big = JSON.stringify({ email: "a@b.c", password: "x".repeat(1_100_000) });
  assert.equal((await call("/api/auth/login", { method: "POST", body: big })).status, 413);
  const nf = await call("/api/khong-ton-tai", { role: "ADMIN" });
  assert.equal(nf.status, 404);
});
