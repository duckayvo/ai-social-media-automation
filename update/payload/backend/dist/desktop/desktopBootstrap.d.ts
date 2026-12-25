import { type DesktopPaths } from "./desktopConfig.js";
export interface DesktopSecrets {
    jwtSecret: string;
    tokenEncryptionKey: string;
}
export declare function loadOrCreateSecrets(secretsFile: string): DesktopSecrets;
export declare function getDesktopPaths(): DesktopPaths | null;
/** Gọi TRƯỚC khi import app: đặt mọi biến môi trường desktop cần. */
export declare function bootstrapDesktopEnv(env?: NodeJS.ProcessEnv): DesktopPaths;
/** Giải mã tệp SQL bất kể mã hoá lúc đóng gói: UTF-16LE/BE (PowerShell
 *  `>` trên Windows), UTF-8 có/không BOM. Trả text UTF-8 sạch. */
export declare function decodeSqlBuffer(buf: Buffer): string;
/** Tách câu lệnh SQL: bỏ dòng chú thích `-- ...` NHƯNG giữ câu lệnh sau
 *  chú thích (Prisma sinh "-- CreateTable\\nCREATE TABLE ..." — bản cũ lọc
 *  bỏ cả khối bắt đầu bằng -- nên không bảng nào được tạo). */
export declare function splitSqlStatements(sql: string): string[];
/** Rút gọn lỗi DB để hiện trên màn hình/ghi log: bỏ đường dẫn dài, cắt ngắn,
 *  không chứa secret (lỗi Prisma/SQLite không mang token). */
export declare function sanitizeDbError(err: unknown): string;
export declare function getLastDatabaseError(): string | null;
export declare function recordDatabaseError(err: unknown, logFile?: string): string;
export declare function clearDatabaseError(): void;
/** Tạo bảng SQLite lần đầu. Ưu tiên init.sql đóng gói (tự giải mã mọi mã
 *  hoá); thiếu/hỏng/không tạo được bảng users thì dùng SQL nhúng sẵn trong
 *  backend (embeddedInitSql) — payload cập nhật trong app mang theo nên sửa
 *  được mà không cần cài lại bộ cài. Đã có bảng users thì bỏ qua. */
export declare function ensureDesktopDatabase(db: any, initSqlPath: string, migrationsDir?: string): Promise<{
    created: boolean;
    appliedMigrations: string[];
    source: "existing" | "init.sql" | "embedded";
}>;
/** Migration SQLite đánh số (backend/prisma/migrations/NNNN_ten.sql) đi kèm
 *  payload cập nhật. Mỗi tệp chạy một lần, ghi vào _asma_migrations. DB tạo
 *  mới từ init.sql mới nhất thì đánh dấu đã áp dụng, không chạy lại. SQL
 *  migration phải idempotent (IF NOT EXISTS...) để an toàn khi chạy lại. */
export declare function applyDesktopMigrations(db: any, migrationsDir: string, freshDatabase: boolean): Promise<string[]>;
