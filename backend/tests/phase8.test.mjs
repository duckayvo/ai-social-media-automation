// Phase 8 — cookie session + CSRF, Meta data deletion, deployment assets.
// Mock/fake only; no real Meta/DB.
process.env.JWT_SECRET = "phase8-test-secret-du-dai-cho-jwt-1234567890";
process.env.APP_MODE = "development";
delete process.env.DATABASE_URL;
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdtempSync, copyFileSync, readFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import jwt from "jsonwebtoken";

const { parseCookies, csrfMatches, sessionMaxAgeSeconds, SESSION_COOKIE, CSRF_COOKIE } =
  await import("../src/utils/session.ts");
const { verifySignedRequest, deletionConfirmationCode, deleteFacebookUserData } =
  await import("../src/modules/facebook/dataDeletion.ts");
const { createApp } = await import("../src/app.ts");

test("cookie parser + CSRF double-submit khớp/không khớp", () => {
  assert.deepEqual(parseCookies("a=1; asma_csrf=abc%20def; x="), { a: "1", asma_csrf: "abc def", x: "" });
  const req = (cookie, header) => ({ header: (n) => n === "cookie" ? cookie : header });
  assert.equal(csrfMatches(req("asma_csrf=token123", "token123")), true);
  assert.equal(csrfMatches(req("asma_csrf=token123", "token124")), false);
  assert.equal(csrfMatches(req("asma_csrf=token123", "")), false);
  assert.equal(csrfMatches(req("", "token123")), false);
  assert.equal(sessionMaxAgeSeconds("12h"), 43200);
  assert.equal(sessionMaxAgeSeconds("7d"), 604800);
  assert.equal(sessionMaxAgeSeconds("lạ"), 43200);
});

function signedRequest(payload, secret) {
  const encoded = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const sig = createHmac("sha256", secret).update(encoded).digest("base64url");
  return sig + "." + encoded;
}
test("Meta signed_request: chữ ký đúng qua, sai secret/giả payload bị chặn", () => {
  const secret = "app-secret-test";
  const good = signedRequest({ user_id: "12345", algorithm: "HMAC-SHA256", issued_at: 1 }, secret);
  assert.equal(verifySignedRequest(good, secret)?.user_id, "12345");
  assert.equal(verifySignedRequest(good, "secret-khac"), null);
  const forged = good.split(".")[0] + "." +
    Buffer.from(JSON.stringify({ user_id: "999", algorithm: "HMAC-SHA256" })).toString("base64url");
  assert.equal(verifySignedRequest(forged, secret), null);
  assert.equal(verifySignedRequest("khong-co-dau-cham", secret), null);
  assert.equal(verifySignedRequest(signedRequest({ algorithm: "HMAC-SHA256" }, secret), secret), null);
  assert.equal(deletionConfirmationCode("12345", secret).length, 24);
});

test("xoá dữ liệu Facebook: xoá token + Page + tài khoản, ghi audit", async () => {
  const calls = [];
  const tx = {
    facebookPage: { findMany: async () => [{ id: "p1" }, { id: "p2" }],
      deleteMany: async (a) => calls.push(["pages", a]) },
    encryptedPageToken: { deleteMany: async (a) => calls.push(["tokens", a]) },
    facebookAccount: { deleteMany: async (a) => calls.push(["accounts", a]) },
    auditLog: { create: async (a) => calls.push(["audit", a]) },
  };
  const db = {
    facebookAccount: { findMany: async () => [{ id: "a1", organizationId: "org1" }] },
    $transaction: async (fn) => fn(tx),
  };
  assert.equal(await deleteFacebookUserData(db, "12345"), 1);
  assert.deepEqual(calls.map((c) => c[0]), ["tokens", "pages", "accounts", "audit"]);
  const empty = { facebookAccount: { findMany: async () => [] } };
  assert.equal(await deleteFacebookUserData(empty, "khong-co"), 0);
});

test("generate-secrets: sinh đủ secret mạnh, chạy lại không đổi secret cũ", () => {
  const root = join(dirname(fileURLToPath(import.meta.url)), "..", ".."); // pathname hỏng trên Windows (/D:/...)
  const dir = mkdtempSync(join(tmpdir(), "asma-secrets-"));
  copyFileSync(join(root, ".env.production.example"), join(dir, ".env.production.example"));
  execFileSync("node", [join(root, "scripts/generate-secrets.mjs")], { cwd: dir, stdio: "pipe" });
  const first = readFileSync(join(dir, ".env.production"), "utf8");
  assert.ok(!first.includes("CHANGE_ME_GENERATED_BY_SCRIPT"));
  const get = (k) => new RegExp("^" + k + "=(.*)$", "m").exec(first)[1].trim(); // CRLF trên Windows
  assert.ok(get("JWT_SECRET").length >= 32);
  assert.equal(Buffer.from(get("TOKEN_ENCRYPTION_KEY"), "base64").length, 32);
  assert.equal(get("MINIO_ROOT_PASSWORD"), get("S3_SECRET_KEY"));
  assert.ok(get("DATABASE_URL").includes(get("POSTGRES_PASSWORD")));
  execFileSync("node", [join(root, "scripts/generate-secrets.mjs")], { cwd: dir, stdio: "pipe" });
  assert.equal(readFileSync(join(dir, ".env.production"), "utf8"), first);
});

test("deployment assets: compose prod chỉ Caddy mở cổng, có backup/restore/Caddyfile", () => {
  const root = join(dirname(fileURLToPath(import.meta.url)), "..", ".."); // pathname hỏng trên Windows (/D:/...)
  const compose = readFileSync(join(root, "docker-compose.prod.yml"), "utf8");
  assert.match(compose, /caddy:/);
  assert.match(compose, /"443:443"/);
  // postgres/redis/minio/backend/frontend không có ports: (chỉ caddy có)
  assert.equal((compose.match(/^\s+ports:/gm) ?? []).length, 1);
  for (const f of ["deploy/Caddyfile", "scripts/backup.sh", "scripts/restore.sh",
    "scripts/generate-secrets.mjs", ".env.production.example"]) {
    assert.ok(existsSync(join(root, f)), f);
  }
  const example = readFileSync(join(root, ".env.production.example"), "utf8");
  assert.ok(!/sk-[A-Za-z0-9]{20,}/.test(example));
});

// --- API smoke cookie/CSRF/logout/health sâu ---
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

test("cookie phiên: GET /me qua, POST thiếu CSRF 403, đủ CSRF qua phân quyền", async () => {
  const cookie = SESSION_COOKIE + "=" + tokenFor("ADMIN") + "; " + CSRF_COOKIE + "=csrf-token-123";
  const me = await fetch(base + "/api/auth/me", { headers: { Cookie: cookie } });
  assert.equal(me.status, 200);
  const noCsrf = await fetch(base + "/api/posts", {
    method: "POST", headers: { Cookie: cookie, "Content-Type": "application/json" },
    body: JSON.stringify({ body: "x" }),
  });
  assert.equal(noCsrf.status, 403);
  assert.match((await noCsrf.json()).error, /CSRF/);
  const withCsrf = await fetch(base + "/api/posts", {
    method: "POST",
    headers: { Cookie: cookie, "Content-Type": "application/json", "X-CSRF-Token": "csrf-token-123" },
    body: JSON.stringify({ body: "x" }),
  });
  assert.equal(withCsrf.status, 503); // qua CSRF + phân quyền, dừng ở chưa DB
});

test("logout: thiếu CSRF 403, đủ CSRF xoá cookie phiên", async () => {
  const cookie = SESSION_COOKIE + "=" + tokenFor("ADMIN") + "; " + CSRF_COOKIE + "=csrf-token-123";
  const bad = await fetch(base + "/api/auth/logout", { method: "POST", headers: { Cookie: cookie } });
  assert.equal(bad.status, 403);
  const good = await fetch(base + "/api/auth/logout", {
    method: "POST", headers: { Cookie: cookie, "X-CSRF-Token": "csrf-token-123" },
  });
  assert.equal(good.status, 200);
  const setCookie = good.headers.getSetCookie?.() ?? [good.headers.get("set-cookie") ?? ""];
  assert.ok(setCookie.some((c) => c.startsWith(SESSION_COOKIE + "=;") && /HttpOnly/i.test(c) && /Max-Age=0/i.test(c)));
});

test("health sâu: có checks DB/Redis/worker, không lộ secret", async () => {
  const res = await fetch(base + "/api/health");
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.ok(body.checks.database && body.checks.redis && body.checks.worker);
  assert.equal(body.checks.database.status, "not_configured");
  assert.ok(!JSON.stringify(body).includes(process.env.JWT_SECRET));
  const live = await fetch(base + "/api/health/live");
  assert.equal(live.status, 200);
});

test("data-deletion callback chưa cấu hình Meta trả 503 trung thực", async () => {
  const res = await fetch(base + "/api/facebook/data-deletion", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: "signed_request=abc.def",
  });
  assert.equal(res.status, 503);
});
