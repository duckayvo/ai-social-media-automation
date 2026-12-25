// Sinh SQL tạo bảng SQLite nhúng trong backend (dự phòng khi init.sql đóng
// gói thiếu/hỏng/sai mã hoá). Nguồn sự thật: backend/prisma/schema.sqlite.prisma.
// Chạy: node scripts/generate-embedded-init-sql.mjs
// Kết quả: backend/src/desktop/embeddedInitSql.ts (commit vào repo để payload
// cập nhật trong app luôn mang theo).
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const SCALAR_TYPES = {
  String: "TEXT", Int: "INTEGER", BigInt: "BIGINT", Float: "REAL",
  Boolean: "BOOLEAN", DateTime: "DATETIME", Json: "JSONB", Bytes: "BLOB",
};

function defaultSql(line) {
  if (/@default\(now\(\)\)/.test(line)) return " DEFAULT CURRENT_TIMESTAMP";
  const m = line.match(/@default\(([^)]*)\)/);
  if (!m) return "";
  const raw = m[1].trim();
  if (raw === "now()") return " DEFAULT CURRENT_TIMESTAMP";
  if (raw === "cuid()" || raw === "uuid()" || raw === "autoincrement()") return "";
  if (/^".*"$/.test(raw)) return " DEFAULT " + raw.replace(/"/g, "'");
  if (raw === "true" || raw === "false") return " DEFAULT " + raw;
  if (/^-?\d+(\.\d+)?$/.test(raw)) return " DEFAULT " + raw;
  return "";
}

/** schema.sqlite.prisma -> mảng câu lệnh CREATE TABLE/INDEX idempotent. */
export function buildEmbeddedInitSql(schemaText) {
  const statements = [];
  const modelRe = /model\s+(\w+)\s*\{([\s\S]*?)\n\}/g;
  let model;
  while ((model = modelRe.exec(schemaText)) !== null) {
    const [, modelName, body] = model;
    const mapMatch = body.match(/@@map\("([^"]+)"\)/);
    const table = mapMatch ? mapMatch[1] : modelName;
    const columns = [];
    const indexes = [];
    for (const rawLine of body.split("\n")) {
      const line = rawLine.replace(/\/\/.*$/, "").trim();
      if (!line) continue;
      const unique = line.match(/^@@unique\(\[([^\]]+)\]\)/);
      if (unique) {
        const cols = unique[1].split(",").map((c) => '"' + c.trim() + '"');
        indexes.push('CREATE UNIQUE INDEX IF NOT EXISTS "' + table + "_" +
          unique[1].split(",").map((c) => c.trim()).join("_") + '_key" ON "' +
          table + '"(' + cols.join(", ") + ")");
        continue;
      }
      const index = line.match(/^@@index\(\[([^\]]+)\]\)/);
      if (index) {
        const cols = index[1].split(",").map((c) => '"' + c.trim() + '"');
        indexes.push('CREATE INDEX IF NOT EXISTS "' + table + "_" +
          index[1].split(",").map((c) => c.trim()).join("_") + '_idx" ON "' +
          table + '"(' + cols.join(", ") + ")");
        continue;
      }
      if (line.startsWith("@@")) continue;
      const field = line.match(/^(\w+)\s+(\w+)(\?|\[\])?/);
      if (!field) continue;
      const [, name, type, modifier] = field;
      if (!(type in SCALAR_TYPES) || modifier === "[]") continue; // quan hệ
      let col = '"' + name + '" ' + SCALAR_TYPES[type];
      if (/@id\b/.test(line)) col += " NOT NULL PRIMARY KEY";
      else if (modifier !== "?") col += " NOT NULL";
      col += defaultSql(line);
      columns.push(col);
      if (/@unique\b/.test(line)) {
        indexes.push('CREATE UNIQUE INDEX IF NOT EXISTS "' + table + "_" + name +
          '_key" ON "' + table + '"("' + name + '")');
      }
    }
    statements.push('CREATE TABLE IF NOT EXISTS "' + table + '" (\n    ' +
      columns.join(",\n    ") + "\n)");
    statements.push(...indexes);
  }
  return statements;
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (isMain) {
  const root = join(dirname(fileURLToPath(import.meta.url)), "..");
  const schema = readFileSync(join(root, "backend", "prisma", "schema.sqlite.prisma"), "utf8");
  const statements = buildEmbeddedInitSql(schema);
  const out = "// TỰ SINH bởi scripts/generate-embedded-init-sql.mjs từ\n" +
    "// backend/prisma/schema.sqlite.prisma — đừng sửa tay. SQL tạo bảng\n" +
    "// SQLite nhúng sẵn: dự phòng khi init.sql đóng gói thiếu/hỏng/sai mã\n" +
    "// hoá, để app Windows tự tạo được dữ liệu lần đầu không cần bộ cài.\n" +
    "export const EMBEDDED_INIT_SQL: string[] = " +
    JSON.stringify(statements, null, 2) + ";\n";
  writeFileSync(join(root, "backend", "src", "desktop", "embeddedInitSql.ts"), out);
  console.log("Đã sinh embeddedInitSql.ts:", statements.length, "câu lệnh");
}
