// Phát hành bản cập nhật trong app (kiểu P-Care Auto) cho bản Windows.
//
//   node scripts/publish-update.mjs --version 0.9.2 --notes "Sửa lỗi ..." [--skip-build]
//
// Script: nâng version mọi nơi (package.json x3, tauri.conf.json, Cargo.toml,
// SHELL_VERSION trong main.rs), build backend+frontend, sinh init.sql nếu
// Prisma chạy được, đóng gói payload code-only vào update/payload/ và ghi
// update/manifest.json (SHA-256 từng tệp). Sau đó đẩy code + update/ lên
// GitHub main: app của người dùng tự thấy bản mới trong Cài đặt hệ thống,
// không cần Run workflow/cài lại — trừ khi đổi vỏ app/thư viện/schema
// (depsFingerprint khác sẽ khiến app báo cần bộ cài).
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync,
  statSync, writeFileSync,
} from "node:fs";
import { dirname, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
function argValue(name) {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
}
const version = argValue("--version");
const notes = argValue("--notes") ?? "";
const skipBuild = args.includes("--skip-build");
if (!version || !/^\d+\.\d+\.\d+$/.test(version)) {
  console.error("Dùng: node scripts/publish-update.mjs --version x.y.z --notes \"...\" [--skip-build]");
  process.exit(1);
}

function run(cmd, cmdArgs, cwd) {
  console.log("$", cmd, cmdArgs.join(" "), "(trong", relative(root, cwd) || ".", ")");
  execFileSync(cmd, cmdArgs, { cwd, stdio: "inherit", shell: process.platform === "win32" });
}
function sha256(data) { return createHash("sha256").update(data).digest("hex"); }

// 1. Nâng version mọi nơi cho khớp nhau.
for (const rel of ["backend/package.json", "frontend/package.json", "desktop/package.json",
                   "desktop/src-tauri/tauri.conf.json",
                   "backend/package-lock.json", "frontend/package-lock.json"]) {
  if (!existsSync(join(root, rel))) continue;
  const file = join(root, rel);
  const json = JSON.parse(readFileSync(file, "utf8"));
  json.version = version;
  if (json.packages?.[""]) json.packages[""].version = version;
  writeFileSync(file, JSON.stringify(json, null, 2) + "\n");
}
for (const [rel, pattern] of [
  ["desktop/src-tauri/Cargo.toml", /^version = ".*"$/m],
  ["desktop/src-tauri/src/main.rs", /const SHELL_VERSION: &str = ".*";/],
]) {
  const file = join(root, rel);
  const text = readFileSync(file, "utf8");
  const next = rel.endsWith("Cargo.toml")
    ? text.replace(pattern, `version = "${version}"`)
    : text.replace(pattern, `const SHELL_VERSION: &str = "${version}";`);
  if (next === text && !text.includes(version)) throw new Error("Không nâng được version trong " + rel);
  writeFileSync(file, next);
}
console.log("Đã nâng version lên", version);

// 2. Build backend + frontend (+ init.sql nếu Prisma chạy được tại đây).
if (!skipBuild) {
  run("npm", ["run", "build"], join(root, "backend"));
  run("npm", ["run", "build"], join(root, "frontend"));
  try {
    run("node", [join(root, "scripts", "generate-sqlite-schema.mjs")], root);
    const initSql = execFileSync("npx", ["prisma", "migrate", "diff", "--from-empty",
      "--to-schema-datamodel", "prisma/schema.sqlite.prisma", "--script"],
      { cwd: join(root, "backend"), shell: process.platform === "win32" });
    writeFileSync(join(root, "backend", "prisma", "init.sql"), initSql);
    console.log("Đã sinh backend/prisma/init.sql");
  } catch {
    console.warn("Không sinh được init.sql tại đây (Prisma engine) — dùng init.sql hiện có nếu có.");
  }
}

// 3. Đóng gói payload code-only.
const updateDir = join(root, "update");
const payloadDir = join(updateDir, "payload");
rmSync(payloadDir, { recursive: true, force: true });
const copies = [
  ["backend/dist", "backend/dist"],
  ["backend/package.json", "backend/package.json"],
  ["backend/prisma/schema.sqlite.prisma", "backend/prisma/schema.sqlite.prisma"],
  ["frontend/dist", "frontend"],
];
if (existsSync(join(root, "backend", "prisma", "init.sql"))) {
  copies.push(["backend/prisma/init.sql", "backend/prisma/init.sql"]);
} else {
  console.warn("Thiếu backend/prisma/init.sql — payload không kèm init.sql (DB cũ vẫn dùng migrations).");
}
if (existsSync(join(root, "backend", "prisma", "migrations"))) {
  copies.push(["backend/prisma/migrations", "backend/prisma/migrations"]);
}
for (const [src, dest] of copies) {
  const from = join(root, src);
  if (!existsSync(from)) throw new Error("Thiếu " + src + " — hãy build trước.");
  mkdirSync(dirname(join(payloadDir, dest)), { recursive: true });
  cpSync(from, join(payloadDir, dest), { recursive: true });
}

// 4. Manifest: SHA-256 từng tệp + dấu vân tay thư viện/schema.
function listFiles(dir) {
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...listFiles(full));
    else if (entry.isFile()) out.push(full);
  }
  return out;
}
const files = listFiles(payloadDir).sort().map((full) => {
  const data = readFileSync(full);
  return {
    path: relative(payloadDir, full).split(sep).join("/"),
    sha256: sha256(data),
    size: statSync(full).size,
  };
});
const backendPkg = JSON.parse(readFileSync(join(root, "backend", "package.json"), "utf8"));
const schema = readFileSync(join(root, "backend", "prisma", "schema.sqlite.prisma"), "utf8");
const manifest = {
  version,
  minShellVersion: "0.9.1", // vỏ đầu tiên có cập nhật trong app
  notes,
  depsFingerprint: sha256(JSON.stringify(backendPkg.dependencies ?? {}) + "\n" + schema),
  files,
};
mkdirSync(updateDir, { recursive: true });
writeFileSync(join(updateDir, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n");
const totalKb = Math.round(files.reduce((sum, f) => sum + f.size, 0) / 1024);
console.log(`Payload ${version}: ${files.length} tệp, ${totalKb} KB -> update/manifest.json`);
console.log("Bước tiếp: đẩy code + thư mục update/ lên GitHub main. App người dùng sẽ thấy bản mới trong Cài đặt hệ thống.");
