// Sinh backend/prisma/schema.sqlite.prisma từ schema.prisma (PostgreSQL)
// cho bản Windows. Khác biệt SQLite được xử lý trung thực:
//  - enum không được SQLite/Prisma hỗ trợ -> String, @default(VALUE) -> @default("VALUE")
//    (code ứng dụng đã dùng chuỗi enum ở mọi nơi; validation ở tầng service).
//  - Decimal KHÔNG được Prisma hỗ trợ trên SQLite (lỗi P1012 khi generate/migrate diff)
//    -> Float, bỏ @db.Decimal(14,2). priceVnd là số tiền VND, Float đủ chính xác.
//  - Json được Prisma hỗ trợ trên SQLite (lưu dạng text JSON) nên giữ nguyên.
// Chạy: node scripts/generate-sqlite-schema.mjs
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const sourcePath = join(root, "backend", "prisma", "schema.prisma");
const targetPath = join(root, "backend", "prisma", "schema.sqlite.prisma");

export function toSqliteSchema(source) {
  source = source.replace(/\r\n/g, "\n"); // checkout Windows CRLF: regex neo \n phải khớp
  const enums = new Map();
  for (const match of source.matchAll(/^enum\s+(\w+)\s*\{([^}]*)\}/gm)) {
    enums.set(match[1], match[2].trim().split(/\s+/).filter(Boolean));
  }
  let out = source
    .replace(/^\/\/.*$/m, "// AI Social Media Automation — SQLite schema cho bản Windows (sinh tự động, đừng sửa tay).\n// Nguồn: schema.prisma; sinh bằng scripts/generate-sqlite-schema.mjs")
    .replace(/datasource db \{[^}]*\}/,
      'datasource db { provider = "sqlite"; url = env("DATABASE_URL") }')
    .replace(/^enum\s+\w+\s*\{[^}]*\}\n/gm, "")
    .replace(/\s+@db\.Decimal\([^)]*\)/g, "")
    .replace(/\bDecimal(\?)?(?=\s)/g, "Float$1");
  for (const [name, values] of enums) {
    out = out.replace(new RegExp("\\b" + name + "(\\?)?(\\s+@default\\()([A-Z_]+)(\\))", "g"),
      (_m, opt, pre, value, post) => "String" + (opt ?? "") + pre + '"' + value + '"' + post);
    out = out.replace(new RegExp("\\b" + name + "(\\?)?(?=\\s|\\n)", "g"),
      (_m, opt) => "String" + (opt ?? ""));
    void values;
  }
  return out;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const generated = toSqliteSchema(readFileSync(sourcePath, "utf8"));
  writeFileSync(targetPath, generated);
  console.log("Đã sinh " + targetPath);
}
