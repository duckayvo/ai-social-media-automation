// Khởi động bản Windows: tự sinh khoá máy lần đầu, trỏ DB/media vào
// app-data, nạp cài đặt Meta/AI đã mã hoá. Không cần .env, không cần VPS.
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { homedir } from "node:os";
import { randomBytes } from "node:crypto";
import {
  desktopBaseUrl, desktopOAuthRedirectUri, desktopPaths, desktopPort,
  resolveAppDataDir, sqliteDatabaseUrl, type DesktopPaths,
} from "./desktopConfig.js";
import { applyDesktopSettingsToEnv, loadDesktopSettings } from "./desktopSettings.js";

export interface DesktopSecrets { jwtSecret: string; tokenEncryptionKey: string }

export function loadOrCreateSecrets(secretsFile: string): DesktopSecrets {
  try {
    const raw = JSON.parse(readFileSync(secretsFile, "utf8")) as Partial<DesktopSecrets>;
    if (raw.jwtSecret && raw.jwtSecret.length >= 32 &&
        Buffer.from(raw.tokenEncryptionKey ?? "", "base64").length === 32) {
      return { jwtSecret: raw.jwtSecret, tokenEncryptionKey: raw.tokenEncryptionKey! };
    }
  } catch { /* lần đầu chạy */ }
  const secrets: DesktopSecrets = {
    jwtSecret: randomBytes(48).toString("base64url"),
    tokenEncryptionKey: randomBytes(32).toString("base64"),
  };
  mkdirSync(secretsFile.replace(/[\\/][^\\/]*$/, ""), { recursive: true });
  writeFileSync(secretsFile, JSON.stringify(secrets, null, 2), { mode: 0o600 });
  return secrets;
}

let activePaths: DesktopPaths | null = null;
export function getDesktopPaths(): DesktopPaths | null { return activePaths; }

/** Gọi TRƯỚC khi import app: đặt mọi biến môi trường desktop cần. */
export function bootstrapDesktopEnv(env: NodeJS.ProcessEnv = process.env): DesktopPaths {
  const paths = desktopPaths(resolveAppDataDir(env, process.platform, homedir()));
  mkdirSync(paths.appDataDir, { recursive: true });
  mkdirSync(paths.mediaDir, { recursive: true });
  const secrets = loadOrCreateSecrets(paths.secretsFile);
  env.DESKTOP_MODE = "true";
  env.APP_DATA_DIR = paths.appDataDir;
  env.APP_MODE = env.APP_MODE ?? "development";
  env.BACKEND_PORT = String(desktopPort(env));
  env.DATABASE_URL = sqliteDatabaseUrl(paths.databaseFile);
  env.JWT_SECRET = secrets.jwtSecret;
  env.TOKEN_ENCRYPTION_KEY = secrets.tokenEncryptionKey;
  env.MEDIA_STORAGE = "local";
  env.MEDIA_LOCAL_DIR = paths.mediaDir;
  env.CORS_ORIGIN = desktopBaseUrl(env);
  env.FRONTEND_URL = desktopBaseUrl(env);
  env.META_REDIRECT_URI = desktopOAuthRedirectUri(env);
  const key = Buffer.from(secrets.tokenEncryptionKey, "base64");
  applyDesktopSettingsToEnv(loadDesktopSettings(paths.settingsFile, key), env);
  activePaths = paths;
  return paths;
}

/** Tạo bảng SQLite lần đầu từ init.sql đóng gói kèm app (sinh lúc build từ
 *  schema.sqlite.prisma). Đã có bảng thì bỏ qua — dữ liệu cũ giữ nguyên. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function ensureDesktopDatabase(
  db: any, initSqlPath: string, migrationsDir = "",
): Promise<{ created: boolean; appliedMigrations: string[] }> {
  const rows = await db.$queryRawUnsafe(
    "SELECT name FROM sqlite_master WHERE type='table' AND name='users'");
  const exists = Array.isArray(rows) && rows.length > 0;
  let created = false;
  if (!exists) {
    if (!existsSync(initSqlPath)) {
      throw new Error("Thiếu tệp khởi tạo cơ sở dữ liệu (init.sql) trong bản cài đặt. Hãy cài lại app.");
    }
    const sql = readFileSync(initSqlPath, "utf8");
    const statements = sql.split(/;\s*\n/).map((s) => s.trim()).filter((s) => s && !s.startsWith("--"));
    for (const statement of statements) {
      await db.$executeRawUnsafe(statement);
    }
    created = true;
  }
  const appliedMigrations = await applyDesktopMigrations(db, migrationsDir, created);
  return { created, appliedMigrations };
}

/** Migration SQLite đánh số (backend/prisma/migrations/NNNN_ten.sql) đi kèm
 *  payload cập nhật. Mỗi tệp chạy một lần, ghi vào _asma_migrations. DB tạo
 *  mới từ init.sql mới nhất thì đánh dấu đã áp dụng, không chạy lại. SQL
 *  migration phải idempotent (IF NOT EXISTS...) để an toàn khi chạy lại. */
export async function applyDesktopMigrations(
  db: any, migrationsDir: string, freshDatabase: boolean,
): Promise<string[]> {
  if (!migrationsDir || !existsSync(migrationsDir)) return [];
  const files = readdirSync(migrationsDir)
    .filter((name) => /^\d{4}_[a-z0-9_]+\.sql$/i.test(name))
    .sort();
  if (files.length === 0) return [];
  await db.$executeRawUnsafe(
    "CREATE TABLE IF NOT EXISTS \"_asma_migrations\" (" +
    "\"name\" TEXT NOT NULL PRIMARY KEY, \"applied_at\" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP)");
  const doneRows = await db.$queryRawUnsafe("SELECT name FROM \"_asma_migrations\"");
  const done = new Set<string>(Array.isArray(doneRows) ? doneRows.map((r: any) => String(r.name)) : []);
  const applied: string[] = [];
  for (const file of files) {
    if (done.has(file)) continue;
    if (!freshDatabase) {
      const sql = readFileSync(join(migrationsDir, file), "utf8");
      const statements = sql.split(/;\s*\n/).map((s) => s.trim()).filter((s) => s && !s.startsWith("--"));
      for (const statement of statements) {
        await db.$executeRawUnsafe(statement);
      }
      applied.push(file);
    }
    await db.$executeRawUnsafe(
      "INSERT OR IGNORE INTO \"_asma_migrations\" (\"name\") VALUES ('" + file.replace(/'/g, "''") + "')");
  }
  return applied;
}
