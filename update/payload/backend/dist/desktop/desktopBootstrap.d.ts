import { type DesktopPaths } from "./desktopConfig.js";
export interface DesktopSecrets {
    jwtSecret: string;
    tokenEncryptionKey: string;
}
export declare function loadOrCreateSecrets(secretsFile: string): DesktopSecrets;
export declare function getDesktopPaths(): DesktopPaths | null;
/** Gọi TRƯỚC khi import app: đặt mọi biến môi trường desktop cần. */
export declare function bootstrapDesktopEnv(env?: NodeJS.ProcessEnv): DesktopPaths;
/** Tạo bảng SQLite lần đầu từ init.sql đóng gói kèm app (sinh lúc build từ
 *  schema.sqlite.prisma). Đã có bảng thì bỏ qua — dữ liệu cũ giữ nguyên. */
export declare function ensureDesktopDatabase(db: any, initSqlPath: string, migrationsDir?: string): Promise<{
    created: boolean;
    appliedMigrations: string[];
}>;
/** Migration SQLite đánh số (backend/prisma/migrations/NNNN_ten.sql) đi kèm
 *  payload cập nhật. Mỗi tệp chạy một lần, ghi vào _asma_migrations. DB tạo
 *  mới từ init.sql mới nhất thì đánh dấu đã áp dụng, không chạy lại. SQL
 *  migration phải idempotent (IF NOT EXISTS...) để an toàn khi chạy lại. */
export declare function applyDesktopMigrations(db: any, migrationsDir: string, freshDatabase: boolean): Promise<string[]>;
