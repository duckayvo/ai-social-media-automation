// Đóng gói resources cho bản Windows vào desktop/resources/:
//   backend/       dist đã biên dịch + node_modules runtime + prisma/init.sql
//   frontend-dist/ giao diện đã build (backend phục vụ ở localhost:47821)
// Chạy trên máy build (GitHub Actions windows-latest) sau khi:
//   backend: npm ci && node ../scripts/generate-sqlite-schema.mjs
//            && npx prisma generate --schema prisma/schema.sqlite.prisma
//            && npx prisma migrate diff --from-empty
//                 --to-schema-datamodel prisma/schema.sqlite.prisma --script > prisma/init.sql
//            && npm run build
//   frontend: npm ci && npm run build
// Rồi: node scripts/stage-desktop.mjs
import { cpSync, existsSync, mkdirSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const resources = join(root, "desktop", "resources");
const required = [
  join(root, "backend", "dist", "index.js"),
  join(root, "backend", "prisma", "init.sql"),
  join(root, "backend", "node_modules", "@prisma", "client"),
  join(root, "frontend", "dist", "index.html"),
];
for (const file of required) {
  if (!existsSync(file)) {
    console.error("Thiếu " + file + " — hãy build backend/frontend và sinh init.sql trước (xem đầu file này).");
    process.exit(1);
  }
}
rmSync(resources, { recursive: true, force: true });
mkdirSync(join(resources, "backend", "prisma"), { recursive: true });
cpSync(join(root, "backend", "dist"), join(resources, "backend", "dist"), { recursive: true });
cpSync(join(root, "backend", "package.json"), join(resources, "backend", "package.json"));
cpSync(join(root, "backend", "prisma", "init.sql"), join(resources, "backend", "prisma", "init.sql"));
cpSync(join(root, "backend", "prisma", "schema.sqlite.prisma"),
  join(resources, "backend", "prisma", "schema.sqlite.prisma"));
// node_modules runtime: bỏ công cụ build cho nhẹ bộ cài.
cpSync(join(root, "backend", "node_modules"), join(resources, "backend", "node_modules"), {
  recursive: true,
  filter: (src) => !/[\\/](typescript|tsx|prisma|@types|\.bin)([\\/]|$)/.test(src),
});
cpSync(join(root, "frontend", "dist"), join(resources, "frontend-dist"), { recursive: true });
console.log("Đã đóng gói resources vào " + resources);
