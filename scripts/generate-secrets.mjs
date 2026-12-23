#!/usr/bin/env node
// Sinh secret mạnh vào .env.production (không in secret ra màn hình/log).
// Dùng: node scripts/generate-secrets.mjs
// Chỉ thay các giá trị CHANGE_ME_GENERATED_BY_SCRIPT; secret đã có giữ nguyên.
import { randomBytes } from "node:crypto";
import { copyFileSync, existsSync, readFileSync, writeFileSync, chmodSync } from "node:fs";

const file = ".env.production";
if (!existsSync(file)) {
  copyFileSync(".env.production.example", file);
  console.log("Đã tạo .env.production từ file mẫu.");
}
let text = readFileSync(file, "utf8").replace(/\r\n/g, "\n"); // chuẩn hoá CRLF (Windows)
const gen = {
  POSTGRES_PASSWORD: () => randomBytes(24).toString("base64url"),
  JWT_SECRET: () => randomBytes(48).toString("base64url"),
  TOKEN_ENCRYPTION_KEY: () => randomBytes(32).toString("base64"),
  MINIO_PASSWORD: () => randomBytes(24).toString("base64url"),
};
const values = {};
for (const [key, make] of Object.entries(gen)) values[key] = make();

function setVar(name, value) {
  const re = new RegExp("^" + name + "=.*$", "m");
  if (re.test(text)) text = text.replace(re, name + "=" + value);
  else text += "\n" + name + "=" + value + "\n";
}
function current(name) {
  const m = new RegExp("^" + name + "=(.*)$", "m").exec(text);
  return m ? m[1].trim() : "";
}
function fillIfPlaceholder(name, value) {
  const cur = current(name);
  if (!cur || cur.includes("CHANGE_ME")) { setVar(name, value); return true; }
  return false;
}

const changed = [];
if (fillIfPlaceholder("POSTGRES_PASSWORD", values.POSTGRES_PASSWORD)) changed.push("POSTGRES_PASSWORD");
if (fillIfPlaceholder("JWT_SECRET", values.JWT_SECRET)) changed.push("JWT_SECRET");
if (fillIfPlaceholder("TOKEN_ENCRYPTION_KEY", values.TOKEN_ENCRYPTION_KEY)) changed.push("TOKEN_ENCRYPTION_KEY");
// MinIO root password và S3 secret phải khớp nhau.
const minioPw = current("MINIO_ROOT_PASSWORD").includes("CHANGE_ME") || !current("MINIO_ROOT_PASSWORD")
  ? values.MINIO_PASSWORD : current("MINIO_ROOT_PASSWORD");
if (fillIfPlaceholder("MINIO_ROOT_PASSWORD", minioPw)) changed.push("MINIO_ROOT_PASSWORD");
if (fillIfPlaceholder("S3_SECRET_KEY", minioPw)) changed.push("S3_SECRET_KEY");
// DATABASE_URL đồng bộ mật khẩu PostgreSQL (chỉ khi còn placeholder).
if (current("DATABASE_URL").includes("CHANGE_ME")) {
  const user = current("POSTGRES_USER") || "ai_social";
  const db = current("POSTGRES_DB") || "ai_social";
  setVar("DATABASE_URL", `postgresql://${user}:${current("POSTGRES_PASSWORD")}@postgres:5432/${db}?schema=public`);
  changed.push("DATABASE_URL");
}
writeFileSync(file, text);
try { chmodSync(file, 0o600); } catch { /* Windows/FS khác: bỏ qua */ }
console.log(changed.length
  ? "Đã sinh secret cho: " + changed.join(", ") + " (không hiển thị giá trị)."
  : "Không có placeholder nào cần sinh; secret hiện có được giữ nguyên.");
console.log("Tiếp theo: mở .env.production điền DOMAIN, META_APP_ID/SECRET, AI_API_KEY. Không gửi file này qua chat.");
