// Khởi động bản Windows: tự sinh khoá máy lần đầu, trỏ DB/media vào
// app-data, nạp cài đặt Meta/AI đã mã hoá. Không cần .env, không cần VPS.
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { homedir } from "node:os";
import { randomBytes } from "node:crypto";
import { desktopBaseUrl, desktopOAuthRedirectUri, desktopPaths, desktopPort, resolveAppDataDir, sqliteDatabaseUrl, } from "./desktopConfig.js";
import { applyDesktopSettingsToEnv, loadDesktopSettings } from "./desktopSettings.js";
import { EMBEDDED_INIT_SQL } from "./embeddedInitSql.js";
export function loadOrCreateSecrets(secretsFile) {
    try {
        const raw = JSON.parse(readFileSync(secretsFile, "utf8"));
        if (raw.jwtSecret && raw.jwtSecret.length >= 32 &&
            Buffer.from(raw.tokenEncryptionKey ?? "", "base64").length === 32) {
            return { jwtSecret: raw.jwtSecret, tokenEncryptionKey: raw.tokenEncryptionKey };
        }
    }
    catch { /* lần đầu chạy */ }
    const secrets = {
        jwtSecret: randomBytes(48).toString("base64url"),
        tokenEncryptionKey: randomBytes(32).toString("base64"),
    };
    mkdirSync(secretsFile.replace(/[\\/][^\\/]*$/, ""), { recursive: true });
    writeFileSync(secretsFile, JSON.stringify(secrets, null, 2), { mode: 0o600 });
    return secrets;
}
let activePaths = null;
export function getDesktopPaths() { return activePaths; }
/** Gọi TRƯỚC khi import app: đặt mọi biến môi trường desktop cần. */
export function bootstrapDesktopEnv(env = process.env) {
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
/** Giải mã tệp SQL bất kể mã hoá lúc đóng gói: UTF-16LE/BE (PowerShell
 *  `>` trên Windows), UTF-8 có/không BOM. Trả text UTF-8 sạch. */
export function decodeSqlBuffer(buf) {
    if (buf.length >= 2 && buf[0] === 0xff && buf[1] === 0xfe)
        return buf.toString("utf16le").replace(/^\uFEFF/, "");
    if (buf.length >= 2 && buf[0] === 0xfe && buf[1] === 0xff) {
        const swapped = Buffer.alloc(buf.length);
        for (let i = 0; i + 1 < buf.length; i += 2) {
            swapped[i] = buf[i + 1];
            swapped[i + 1] = buf[i];
        }
        return swapped.toString("utf16le").replace(/^\uFEFF/, "");
    }
    // UTF-16 không BOM: nhiều byte 0 xen kẽ.
    if (buf.length >= 4) {
        let evenZeros = 0, oddZeros = 0;
        const n = Math.min(buf.length, 512);
        for (let i = 0; i < n; i++)
            if (buf[i] === 0)
                (i % 2 === 0 ? evenZeros++ : oddZeros++);
        if (oddZeros > n / 8 && evenZeros === 0)
            return buf.toString("utf16le");
        if (evenZeros > n / 8 && oddZeros === 0) {
            const swapped = Buffer.alloc(buf.length);
            for (let i = 0; i + 1 < buf.length; i += 2) {
                swapped[i] = buf[i + 1];
                swapped[i + 1] = buf[i];
            }
            return swapped.toString("utf16le");
        }
    }
    return buf.toString("utf8").replace(/^\uFEFF/, "");
}
/** Tách câu lệnh SQL: bỏ dòng chú thích `-- ...` NHƯNG giữ câu lệnh sau
 *  chú thích (Prisma sinh "-- CreateTable\\nCREATE TABLE ..." — bản cũ lọc
 *  bỏ cả khối bắt đầu bằng -- nên không bảng nào được tạo). */
export function splitSqlStatements(sql) {
    const withoutComments = sql.split("\n")
        .filter((line) => !line.trim().startsWith("--")).join("\n");
    return withoutComments.split(/;\s*\n/).map((s) => s.trim().replace(/;$/, ""))
        .filter((s) => s.length > 0);
}
/** Rút gọn lỗi DB để hiện trên màn hình/ghi log: bỏ đường dẫn dài, cắt ngắn,
 *  không chứa secret (lỗi Prisma/SQLite không mang token). */
export function sanitizeDbError(err) {
    const raw = err instanceof Error ? err.message : String(err ?? "unknown");
    return raw.replace(/\s+/g, " ").trim().slice(0, 500);
}
let lastDatabaseError = null;
export function getLastDatabaseError() { return lastDatabaseError; }
export function recordDatabaseError(err, logFile) {
    lastDatabaseError = sanitizeDbError(err);
    if (logFile) {
        try {
            appendFileSync(logFile, new Date().toISOString() +
                " [desktop] lỗi cơ sở dữ liệu: " + lastDatabaseError + "\n");
        }
        catch { /* log không ghi được thì bỏ qua */ }
    }
    return lastDatabaseError;
}
export function clearDatabaseError() { lastDatabaseError = null; }
/** Tạo bảng SQLite lần đầu. Ưu tiên init.sql đóng gói (tự giải mã mọi mã
 *  hoá); thiếu/hỏng/không tạo được bảng users thì dùng SQL nhúng sẵn trong
 *  backend (embeddedInitSql) — payload cập nhật trong app mang theo nên sửa
 *  được mà không cần cài lại bộ cài. Đã có bảng users thì bỏ qua. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function ensureDesktopDatabase(db, initSqlPath, migrationsDir = "") {
    const hasUsers = async () => {
        const rows = await db.$queryRawUnsafe("SELECT name FROM sqlite_master WHERE type='table' AND name='users'");
        return Array.isArray(rows) && rows.length > 0;
    };
    let created = false;
    let source = "existing";
    if (!(await hasUsers())) {
        let initError = null;
        if (initSqlPath && existsSync(initSqlPath)) {
            try {
                const statements = splitSqlStatements(decodeSqlBuffer(readFileSync(initSqlPath)));
                if (statements.length === 0)
                    throw new Error("init.sql rỗng sau khi giải mã");
                for (const statement of statements)
                    await db.$executeRawUnsafe(statement);
                if (!(await hasUsers()))
                    throw new Error("init.sql chạy xong nhưng chưa có bảng users");
                created = true;
                source = "init.sql";
            }
            catch (err) {
                initError = err;
            }
        }
        if (!created) {
            // Tự phục hồi bằng SQL nhúng (IF NOT EXISTS nên chạy dở dang cũng an toàn).
            try {
                for (const statement of EMBEDDED_INIT_SQL)
                    await db.$executeRawUnsafe(statement);
            }
            catch (err) {
                throw new Error("Không tạo được bảng dữ liệu" +
                    (initError ? " (init.sql: " + sanitizeDbError(initError) + ")" : "") +
                    " — SQL nhúng: " + sanitizeDbError(err));
            }
            if (!(await hasUsers()))
                throw new Error("SQL nhúng chạy xong nhưng chưa có bảng users");
            created = true;
            source = "embedded";
        }
    }
    const appliedMigrations = await applyDesktopMigrations(db, migrationsDir, created);
    clearDatabaseError();
    return { created, appliedMigrations, source };
}
/** Migration SQLite đánh số (backend/prisma/migrations/NNNN_ten.sql) đi kèm
 *  payload cập nhật. Mỗi tệp chạy một lần, ghi vào _asma_migrations. DB tạo
 *  mới từ init.sql mới nhất thì đánh dấu đã áp dụng, không chạy lại. SQL
 *  migration phải idempotent (IF NOT EXISTS...) để an toàn khi chạy lại. */
export async function applyDesktopMigrations(db, migrationsDir, freshDatabase) {
    if (!migrationsDir || !existsSync(migrationsDir))
        return [];
    const files = readdirSync(migrationsDir)
        .filter((name) => /^\d{4}_[a-z0-9_]+\.sql$/i.test(name))
        .sort();
    if (files.length === 0)
        return [];
    await db.$executeRawUnsafe("CREATE TABLE IF NOT EXISTS \"_asma_migrations\" (" +
        "\"name\" TEXT NOT NULL PRIMARY KEY, \"applied_at\" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP)");
    const doneRows = await db.$queryRawUnsafe("SELECT name FROM \"_asma_migrations\"");
    const done = new Set(Array.isArray(doneRows) ? doneRows.map((r) => String(r.name)) : []);
    const applied = [];
    for (const file of files) {
        if (done.has(file))
            continue;
        if (!freshDatabase) {
            const statements = splitSqlStatements(decodeSqlBuffer(readFileSync(join(migrationsDir, file))));
            for (const statement of statements) {
                await db.$executeRawUnsafe(statement);
            }
            applied.push(file);
        }
        await db.$executeRawUnsafe("INSERT OR IGNORE INTO \"_asma_migrations\" (\"name\") VALUES ('" + file.replace(/'/g, "''") + "')");
    }
    return applied;
}
