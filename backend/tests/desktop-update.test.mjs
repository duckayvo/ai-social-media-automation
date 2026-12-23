// Cập nhật tự động trong app: manifest, SHA-256, chống thoát thư mục,
// hoán đổi override + quay lui, migration SQLite. Không mạng thật.
process.env.JWT_SECRET = process.env.JWT_SECRET || "test-secret-at-least-32-chars-long!!";
process.env.APP_MODE = "development";
process.env.DESKTOP_MODE = "true";
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const {
  applyUpdate, compareVersions, evaluateManifest, isSafePayloadPath,
  overrideVersion, parseManifest, previousOverrideVersion, rollbackUpdate,
  sha256Hex,
} = await import("../src/desktop/desktopUpdate.ts");
const { applyDesktopMigrations } = await import("../src/desktop/desktopBootstrap.ts");

function manifestFor(version, files, extra = {}) {
  return parseManifest({
    version, minShellVersion: "0.9.1", notes: "Bản thử", depsFingerprint: "abc",
    files: Object.entries(files).map(([path, content]) => ({
      path, sha256: sha256Hex(content), size: Buffer.byteLength(content),
    })),
    ...extra,
  });
}

test("so sánh version + đường dẫn payload an toàn", () => {
  assert.ok(compareVersions("0.9.2", "0.9.1") > 0);
  assert.ok(compareVersions("0.10.0", "0.9.9") > 0);
  assert.equal(compareVersions("1.0.0", "1.0.0"), 0);
  assert.ok(isSafePayloadPath("backend/dist/index.js"));
  assert.ok(isSafePayloadPath("frontend/assets/app.js"));
  assert.ok(!isSafePayloadPath("../secrets.json"));
  assert.ok(!isSafePayloadPath("backend/../secrets.json"));
  assert.ok(!isSafePayloadPath("/etc/passwd"));
  assert.ok(!isSafePayloadPath("backend/node_modules/express/index.js"));
  assert.ok(!isSafePayloadPath("backend/app.db"));
  assert.ok(!isSafePayloadPath("other/file.js"));
});

test("manifest hỏng/bị sửa bị từ chối", () => {
  assert.throws(() => parseManifest({ version: "x", files: [] }));
  assert.throws(() => parseManifest({
    version: "0.9.2",
    files: [{ path: "../evil.js", sha256: "a".repeat(64), size: 1 }],
  }));
  assert.throws(() => parseManifest({
    version: "0.9.2",
    files: [{ path: "backend/dist/a.js", sha256: "khong-phai-hash", size: 1 }],
  }));
});

test("đánh giá manifest: bản mới, vỏ cũ, đổi thư viện cần bộ cài", () => {
  const manifest = manifestFor("0.9.2", { "backend/dist/index.js": "code" });
  const base = { currentVersion: "0.9.1", shellVersion: "0.9.1", currentDepsFingerprint: "abc" };
  assert.equal(evaluateManifest(manifest, base).updateAvailable, true);
  assert.equal(evaluateManifest(manifest, base).requiresInstaller, false);
  assert.equal(evaluateManifest(manifest, { ...base, currentVersion: "0.9.2" }).updateAvailable, false);
  assert.equal(evaluateManifest(manifest, { ...base, shellVersion: "0.9.0" }).requiresInstaller, true);
  assert.equal(evaluateManifest(manifest, { ...base, currentDepsFingerprint: "khac" }).requiresInstaller, true);
});

test("áp dụng cập nhật: tải tệp đổi, tái dùng tệp giống, hoán đổi + quay lui", async () => {
  const appData = mkdtempSync(join(tmpdir(), "asma-update-"));
  const bundledBackend = join(appData, "bundled-backend");
  mkdirSync(join(bundledBackend, "dist"), { recursive: true });
  writeFileSync(join(bundledBackend, "dist", "same.js"), "giong-nhau");
  const payload = {
    "backend/dist/index.js": "code-moi-092",
    "backend/dist/same.js": "giong-nhau",
    "frontend/index.html": "<html>092</html>",
  };
  const fetchFile = async (url) => {
    const path = url.split("/update/payload/")[1];
    if (!(path in payload)) throw new Error("404 " + path);
    return Buffer.from(payload[path]);
  };
  const result = await applyUpdate({
    appDataDir: appData,
    manifest: manifestFor("0.9.2", payload),
    fetchFile,
    bundledBackendDir: bundledBackend,
  });
  assert.equal(result.version, "0.9.2");
  assert.equal(result.downloadedFiles, 2); // same.js tái dùng tại chỗ
  assert.equal(result.reusedFiles, 1);
  assert.equal(overrideVersion(appData), "0.9.2");
  assert.equal(readFileSync(join(appData, "app-override", "backend", "dist", "index.js"), "utf8"), "code-moi-092");

  // Cập nhật tiếp 0.9.3 rồi quay lui về 0.9.2.
  const payload3 = { ...payload, "backend/dist/index.js": "code-moi-093" };
  await applyUpdate({
    appDataDir: appData,
    manifest: manifestFor("0.9.3", payload3),
    fetchFile: async (url) => Buffer.from(payload3[url.split("/update/payload/")[1]]),
    bundledBackendDir: bundledBackend,
  });
  assert.equal(overrideVersion(appData), "0.9.3");
  assert.equal(previousOverrideVersion(appData), "0.9.2");
  const rolled = rollbackUpdate(appData);
  assert.equal(rolled.version, "0.9.2");
  assert.equal(readFileSync(join(appData, "app-override", "backend", "dist", "index.js"), "utf8"), "code-moi-092");
});

test("tệp tải về bị sửa (SHA-256 sai) thì huỷ, override cũ nguyên vẹn", async () => {
  const appData = mkdtempSync(join(tmpdir(), "asma-update-"));
  const payload = { "backend/dist/index.js": "code-tot" };
  await applyUpdate({
    appDataDir: appData,
    manifest: manifestFor("0.9.2", payload),
    fetchFile: async () => Buffer.from("code-tot"),
  });
  await assert.rejects(
    applyUpdate({
      appDataDir: appData,
      manifest: manifestFor("0.9.3", { "backend/dist/index.js": "code-moi" }),
      fetchFile: async () => Buffer.from("code-bi-sua"), // cùng độ dài? khác hash
    }),
    /SHA-256|sai kích thước/,
  );
  assert.equal(overrideVersion(appData), "0.9.2");
  assert.equal(readFileSync(join(appData, "app-override", "backend", "dist", "index.js"), "utf8"), "code-tot");
  assert.ok(!existsSync(join(appData, "updates", "staging")));
});

test("migration SQLite: chạy một lần, DB mới chỉ đánh dấu", async () => {
  const dir = mkdtempSync(join(tmpdir(), "asma-migrations-"));
  writeFileSync(join(dir, "0001_them_bang.sql"), "CREATE TABLE IF NOT EXISTS \"x\" (\"id\" TEXT);\n");
  writeFileSync(join(dir, "0002_them_cot.sql"), "ALTER TABLE \"x\" ADD COLUMN \"y\" TEXT;\n");
  const executed = [];
  const appliedRows = [];
  const fakeDb = {
    $executeRawUnsafe: async (sql) => { executed.push(sql); },
    $queryRawUnsafe: async () => appliedRows.map((name) => ({ name })),
  };
  // DB cũ: chạy cả hai migration.
  const first = await applyDesktopMigrations(fakeDb, dir, false);
  assert.deepEqual(first, ["0001_them_bang.sql", "0002_them_cot.sql"]);
  assert.ok(executed.some((sql) => sql.includes("CREATE TABLE IF NOT EXISTS \"x\"")));
  // Lần sau đã ghi nhận: không chạy lại.
  appliedRows.push("0001_them_bang.sql", "0002_them_cot.sql");
  const before = executed.length;
  assert.deepEqual(await applyDesktopMigrations(fakeDb, dir, false), []);
  // Chỉ còn câu CREATE TABLE IF NOT EXISTS _asma_migrations vô hại.
  assert.equal(executed.length, before + 1);
  assert.ok(executed[executed.length - 1].includes("_asma_migrations"));
  // DB mới từ init.sql: chỉ đánh dấu, không chạy SQL migration.
  appliedRows.length = 0;
  const freshExecuted = [];
  const freshDb = {
    $executeRawUnsafe: async (sql) => { freshExecuted.push(sql); },
    $queryRawUnsafe: async () => [],
  };
  assert.deepEqual(await applyDesktopMigrations(freshDb, dir, true), []);
  assert.ok(!freshExecuted.some((sql) => sql.includes("ALTER TABLE")));
  assert.ok(freshExecuted.filter((sql) => sql.includes("INSERT OR IGNORE")).length === 2);
});

test("thư mục payload trong repo khớp manifest (nếu đã phát hành)", () => {
  const manifestPath = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "update", "manifest.json");
  if (!existsSync(manifestPath)) return; // chưa chạy publish-update
  const manifest = parseManifest(JSON.parse(readFileSync(manifestPath, "utf8")));
  const payloadDir = join(dirname(manifestPath), "payload");
  for (const file of manifest.files) {
    const data = readFileSync(join(payloadDir, ...file.path.split("/")));
    assert.equal(data.length, file.size, file.path);
    assert.equal(sha256Hex(data), file.sha256, file.path);
  }
});
