// Khởi tạo DB desktop tự phục hồi: init.sql UTF-16 (PowerShell), chú thích
// Prisma trước CREATE TABLE, init.sql thiếu/hỏng -> SQL nhúng tạo đủ bảng.
process.env.JWT_SECRET = "test-secret-test-secret-test-secret-123456";
process.env.APP_MODE = "development";
process.env.DESKTOP_MODE = "true";
delete process.env.DATABASE_URL;
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const {
  decodeSqlBuffer, splitSqlStatements, ensureDesktopDatabase,
  sanitizeDbError, recordDatabaseError, getLastDatabaseError,
} = await import("../src/desktop/desktopBootstrap.ts");
const { EMBEDDED_INIT_SQL } = await import("../src/desktop/embeddedInitSql.ts");
const { buildEmbeddedInitSql } = await import("../../scripts/generate-embedded-init-sql.mjs");
import { readFileSync } from "node:fs";

const PRISMA_SQL = [
  "-- CreateTable",
  'CREATE TABLE "users" (',
  '    "id" TEXT NOT NULL PRIMARY KEY,',
  '    "email" TEXT NOT NULL',
  ");",
  "",
  "-- CreateIndex",
  'CREATE UNIQUE INDEX "users_email_key" ON "users"("email");',
  "",
].join("\n");

test("decodeSqlBuffer: UTF-16LE/BE có BOM, UTF-16 không BOM, UTF-8 BOM", () => {
  const le = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(PRISMA_SQL, "utf16le")]);
  assert.equal(decodeSqlBuffer(le), PRISMA_SQL);
  assert.equal(decodeSqlBuffer(Buffer.from(PRISMA_SQL, "utf16le")), PRISMA_SQL);
  const beBody = Buffer.from(PRISMA_SQL, "utf16le");
  for (let i = 0; i + 1 < beBody.length; i += 2) { const t = beBody[i]; beBody[i] = beBody[i + 1]; beBody[i + 1] = t; }
  assert.equal(decodeSqlBuffer(Buffer.concat([Buffer.from([0xfe, 0xff]), beBody])), PRISMA_SQL);
  assert.equal(decodeSqlBuffer(Buffer.from("﻿" + PRISMA_SQL, "utf8")), PRISMA_SQL);
  assert.equal(decodeSqlBuffer(Buffer.from(PRISMA_SQL, "utf8")), PRISMA_SQL);
});

test("splitSqlStatements giữ CREATE TABLE sau dòng chú thích Prisma", () => {
  const statements = splitSqlStatements(PRISMA_SQL);
  assert.equal(statements.length, 2);
  assert.match(statements[0], /^CREATE TABLE "users"/);
  assert.match(statements[1], /^CREATE UNIQUE INDEX/);
});

test("SQL nhúng khớp schema hiện tại, đủ 23 bảng", () => {
  const schema = readFileSync(new URL("../prisma/schema.sqlite.prisma", import.meta.url), "utf8");
  assert.deepEqual(buildEmbeddedInitSql(schema), EMBEDDED_INIT_SQL);
  assert.equal(EMBEDDED_INIT_SQL.filter((s) => s.startsWith("CREATE TABLE")).length, 23);
});

// DB giả lập tối thiểu theo giao diện Prisma raw dùng trong bootstrap.
function fakeDb() {
  const tables = new Set();
  const executed = [];
  return {
    tables, executed,
    async $queryRawUnsafe(sql) {
      if (sql.includes("sqlite_master")) return tables.has("users") ? [{ name: "users" }] : [];
      return [];
    },
    async $executeRawUnsafe(sql) {
      executed.push(sql);
      const m = sql.match(/CREATE TABLE(?: IF NOT EXISTS)? "(\w+)"/);
      if (m) tables.add(m[1]);
      return 0;
    },
  };
}

test("ensureDesktopDatabase: init.sql UTF-16LE tạo bảng, nguồn init.sql", async () => {
  const dir = mkdtempSync(join(tmpdir(), "asma-dbinit-"));
  const file = join(dir, "init.sql");
  writeFileSync(file, Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(PRISMA_SQL, "utf16le")]));
  const db = fakeDb();
  const result = await ensureDesktopDatabase(db, file, "");
  assert.equal(result.created, true);
  assert.equal(result.source, "init.sql");
  assert.ok(db.tables.has("users"));
});

test("ensureDesktopDatabase: thiếu/hỏng init.sql -> SQL nhúng tạo đủ bảng", async () => {
  const missing = fakeDb();
  const r1 = await ensureDesktopDatabase(missing, join(tmpdir(), "khong-co-init.sql"), "");
  assert.equal(r1.source, "embedded");
  assert.equal(missing.tables.size, 23);

  const dir = mkdtempSync(join(tmpdir(), "asma-dbinit-"));
  const bad = join(dir, "init.sql");
  writeFileSync(bad, Buffer.from([0x00, 0x01, 0x02, 0x03]));
  const corrupt = fakeDb();
  const r2 = await ensureDesktopDatabase(corrupt, bad, "");
  assert.equal(r2.source, "embedded");
  assert.ok(corrupt.tables.has("users"));
});

test("ensureDesktopDatabase: đã có bảng users thì không tạo lại", async () => {
  const db = fakeDb(); db.tables.add("users");
  const result = await ensureDesktopDatabase(db, "", "");
  assert.equal(result.created, false);
  assert.equal(result.source, "existing");
});

test("SQL nhúng chạy thật trên SQLite tạm (node:sqlite nếu có)", async (t) => {
  let DatabaseSync;
  try { ({ DatabaseSync } = await import("node:sqlite")); }
  catch { t.skip("node:sqlite không có trên Node này"); return; }
  const dir = mkdtempSync(join(tmpdir(), "asma-sqlite-"));
  const sqlite = new DatabaseSync(join(dir, "app.db"));
  const db = {
    async $queryRawUnsafe(sql) { return sqlite.prepare(sql).all(); },
    async $executeRawUnsafe(sql) { sqlite.exec(sql); return 0; },
  };
  const result = await ensureDesktopDatabase(db, "", "");
  assert.equal(result.source, "embedded");
  const tables = sqlite.prepare(
    "SELECT name FROM sqlite_master WHERE type='table'").all().map((r) => r.name);
  assert.ok(tables.includes("users") && tables.includes("organizations"));
  assert.equal(tables.length, 23);
  sqlite.close();
});

test("sanitizeDbError + recordDatabaseError ghi log và giữ lỗi gần nhất", () => {
  const dir = mkdtempSync(join(tmpdir(), "asma-dblog-"));
  const log = join(dir, "app.log");
  const detail = recordDatabaseError(new Error("no such table:   users\n  at somewhere"), log);
  assert.equal(detail, "no such table: users at somewhere");
  assert.equal(getLastDatabaseError(), detail);
  assert.match(readFileSync(log, "utf8"), /no such table: users/);
  assert.ok(sanitizeDbError(new Error("x".repeat(900))).length <= 500);
});
