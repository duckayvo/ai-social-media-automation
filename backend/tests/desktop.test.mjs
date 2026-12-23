// Bản Windows desktop: đường dẫn app-data, SQLite, cài đặt mã hoá,
// scheduler đăng bù, thiết lập lần đầu. Không Meta/DB thật.
process.env.JWT_SECRET = "test-jwt-secret-desktop-0123456789abcdef";
process.env.APP_MODE = "development";
process.env.DESKTOP_MODE = "true";
delete process.env.DATABASE_URL;
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const {
  resolveAppDataDir, desktopPaths, sqliteDatabaseUrl, desktopOAuthRedirectUri, DESKTOP_PORT,
} = await import("../src/desktop/desktopConfig.ts");
const { loadOrCreateSecrets, bootstrapDesktopEnv } = await import("../src/desktop/desktopBootstrap.ts");
const { saveDesktopSettings, loadDesktopSettings, maskedDesktopSettings, applyDesktopSettingsToEnv } =
  await import("../src/desktop/desktopSettings.ts");
const { desktopSchedulerTick, countOverdueJobs } = await import("../src/desktop/desktopScheduler.ts");
const { RetryablePublishError } = await import("../src/modules/publishing/publishing.service.ts");
const { getQueueAdapter, desktopQueueAdapter } = await import("../src/queues/publishingQueue.ts");
const { toSqliteSchema } = await import("../../scripts/generate-sqlite-schema.mjs");
const { createApp } = await import("../src/app.ts");

test("đường dẫn app-data Windows/Linux + SQLite URL + redirect URI localhost cố định", () => {
  assert.equal(
    resolveAppDataDir({ APPDATA: "C:\\Users\\Anh\\AppData\\Roaming" }, "win32", "C:\\Users\\Anh"),
    "C:\\Users\\Anh\\AppData\\Roaming\\AI Social Media Automation");
  assert.equal(resolveAppDataDir({ APP_DATA_DIR: "D:\\DuLieu" }, "win32", ""), "D:\\DuLieu");
  assert.equal(resolveAppDataDir({}, "linux", "/home/anh"),
    "/home/anh/.local/share/ai-social-media-automation");
  const paths = desktopPaths("C:\\Users\\Anh\\AppData\\Roaming\\AI Social Media Automation", "win32");
  assert.match(paths.databaseFile, /app\.db$/);
  assert.match(paths.mediaDir, /media$/);
  assert.equal(sqliteDatabaseUrl("C:\\Du Lieu\\app.db"), "file:C:/Du Lieu/app.db");
  assert.equal(sqliteDatabaseUrl("/home/anh/app.db"), "file:/home/anh/app.db");
  assert.equal(DESKTOP_PORT, 47821);
  assert.equal(desktopOAuthRedirectUri({}), "http://localhost:47821/api/facebook/oauth/callback");
});

test("khoá máy tự sinh lần đầu, chạy lại giữ nguyên (token cũ không mất)", () => {
  const dir = mkdtempSync(join(tmpdir(), "asma-desktop-"));
  const file = join(dir, "secrets.json");
  const first = loadOrCreateSecrets(file);
  assert.ok(first.jwtSecret.length >= 32);
  assert.equal(Buffer.from(first.tokenEncryptionKey, "base64").length, 32);
  assert.deepEqual(loadOrCreateSecrets(file), first);
});

test("bootstrap desktop: env trỏ SQLite/media/localhost, không cần .env", () => {
  const dir = mkdtempSync(join(tmpdir(), "asma-desktop-"));
  const env = { DESKTOP_MODE: "true", APP_DATA_DIR: dir };
  const paths = bootstrapDesktopEnv(env);
  assert.equal(env.DATABASE_URL, sqliteDatabaseUrl(paths.databaseFile));
  assert.equal(env.MEDIA_STORAGE, "local");
  assert.equal(env.MEDIA_LOCAL_DIR, paths.mediaDir);
  assert.equal(env.BACKEND_PORT, "47821");
  assert.equal(env.META_REDIRECT_URI, "http://localhost:47821/api/facebook/oauth/callback");
  assert.ok(env.JWT_SECRET.length >= 32);
  assert.ok(existsSync(paths.mediaDir));
});

test("cài đặt Meta/AI lưu mã hoá, DTO chỉ hiện dạng che, nạp vào env", () => {
  const dir = mkdtempSync(join(tmpdir(), "asma-desktop-"));
  const file = join(dir, "settings.json");
  const key = Buffer.alloc(32, 7);
  saveDesktopSettings(file, key, {
    metaAppId: "123456789", metaAppSecret: "secret-that-khong-lo", aiApiKey: "sk-test-123456",
  });
  const raw = readFileSync(file, "utf8");
  assert.ok(!raw.includes("secret-that-khong-lo") && !raw.includes("sk-test-123456"));
  const loaded = loadDesktopSettings(file, key);
  assert.equal(loaded.metaAppSecret, "secret-that-khong-lo");
  const masked = maskedDesktopSettings(loaded);
  assert.equal(masked.metaAppSecretConfigured, true);
  assert.ok(!JSON.stringify(masked).includes("secret-that"));
  assert.equal(masked.aiApiKeyMasked, "••••3456");
  const env = {};
  applyDesktopSettingsToEnv(loaded, env);
  assert.equal(env.META_APP_ID, "123456789");
  assert.equal(env.AI_API_KEY, "sk-test-123456");
  // Sai khoá máy -> coi như chưa nhập, không ném lỗi.
  assert.equal(loadDesktopSettings(file, Buffer.alloc(32, 9)).metaAppSecret, undefined);
});

test("scheduler desktop: đăng job đến hạn + quá hạn, retryable đẩy giờ backoff", async () => {
  const now = new Date("2026-12-23T10:00:00Z");
  const jobs = [
    { id: "j1", scheduledAt: new Date(now.getTime() - 60_000), retryCount: 0 },
    { id: "j2", scheduledAt: new Date(now.getTime() - 3 * 3600_000), retryCount: 0 },
    { id: "j3", scheduledAt: new Date(now.getTime() - 1000), retryCount: 1 },
  ];
  const updates = [];
  const db = { publishingJob: {
    findMany: async () => jobs,
    update: async (a) => { updates.push(a); },
  } };
  const executed = [];
  const result = await desktopSchedulerTick(db, now, async (_db, jobId) => {
    executed.push(jobId);
    if (jobId === "j3") throw new RetryablePublishError("rate limit");
    return { status: "PUBLISHED" };
  });
  assert.deepEqual(executed, ["j1", "j2", "j3"]);
  assert.equal(result.due, 3);
  assert.equal(result.overdue, 1);
  assert.equal(updates.length, 1);
  assert.ok(new Date(updates[0].data.scheduledAt).getTime() > now.getTime());
  assert.equal(await countOverdueJobs(db, now), 3); // fake db trả cả 3
});

test("queue adapter desktop: không Redis, health báo chạy trong app", async () => {
  assert.equal(getQueueAdapter({ DESKTOP_MODE: "true" }), desktopQueueAdapter);
  await desktopQueueAdapter.enqueue({}, 0);
  const health = await desktopQueueAdapter.health();
  assert.equal(health.ok, true);
  assert.match(health.messageVi, /không cần Redis/);
});

test("schema SQLite: enum thành String có default chuỗi, Json giữ, Decimal thành Float", () => {
  const out = toSqliteSchema([
    'datasource db { provider = "postgresql"; url = env("DATABASE_URL") }',
    "enum Role { ADMIN VIEWER }",
    "model M {",
    "  role Role @default(VIEWER)",
    "  status Role?",
    "  price Decimal? @db.Decimal(14, 2)",
    "  data Json?",
    "}",
  ].join("\n"));
  assert.match(out, /provider = "sqlite"/);
  assert.ok(!/^enum /m.test(out));
  assert.match(out, /role String @default\("VIEWER"\)/);
  assert.match(out, /status String\?/);
  assert.match(out, /price Float\?/);
  assert.ok(!/\bDecimal\b/.test(out), "SQLite không hỗ trợ Decimal");
  assert.ok(!out.includes("@db.Decimal"));
  assert.match(out, /data Json\?/);
  // Schema thật đã sinh kèm repo cũng sạch enum.
  const real = readFileSync(new URL("../prisma/schema.sqlite.prisma", import.meta.url), "utf8");
  assert.ok(!/^enum /m.test(real));
  assert.match(real, /provider = "sqlite"/);
});

let server; let base;
before(async () => {
  server = createApp().listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  base = "http://127.0.0.1:" + server.address().port;
});
after(() => server?.close());

test("API desktop: status có banner/redirect, đăng ký mở bị chặn, settings cần đăng nhập", async () => {
  const status = await (await fetch(base + "/api/desktop/status")).json();
  assert.equal(status.desktop, true);
  assert.match(status.bannerVi, /Bản Windows/);
  assert.match(status.bannerVi, /đăng bù khi mở app/);
  assert.equal(status.oauthRedirectUri, "http://localhost:47821/api/facebook/oauth/callback");
  const register = await fetch(base + "/api/auth/register", {
    method: "POST", headers: { "content-type": "application/json" }, body: "{}",
  });
  assert.equal(register.status, 403);
  const settings = await fetch(base + "/api/desktop/settings");
  assert.equal(settings.status, 401);
  const health = await (await fetch(base + "/api/health")).json();
  assert.equal(health.desktop, true);
  assert.equal(health.checks.redis.status, "not_configured");
});

test("Prisma >= 6.2: Json trên SQLite chỉ được hỗ trợ từ 6.2.0", () => {
  const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
  for (const dep of ["prisma", "@prisma/client"]) {
    const range = pkg.dependencies?.[dep] ?? pkg.devDependencies?.[dep] ?? "";
    const m = range.match(/(\d+)\.(\d+)\./);
    assert.ok(m, dep + " phải khai phiên bản rõ ràng");
    const [major, minor] = [Number(m[1]), Number(m[2])];
    assert.ok(major > 6 || (major === 6 && minor >= 2),
      dep + " " + range + " quá cũ: Json/SQLite cần Prisma >= 6.2.0");
  }
});
