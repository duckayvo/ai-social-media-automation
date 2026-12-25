import { isDesktopMode } from "./desktop/desktopConfig.js";
// Bản Windows: bootstrap (app-data, khoá máy, SQLite, cài đặt Meta/AI)
// phải chạy TRƯỚC khi nạp app để mọi module đọc đúng cấu hình.
if (isDesktopMode()) {
    const { bootstrapDesktopEnv, ensureDesktopDatabase, recordDatabaseError } = await import("./desktop/desktopBootstrap.js");
    const paths = bootstrapDesktopEnv();
    const { getPrisma } = await import("./config/prisma.js");
    const initSql = (process.env.DESKTOP_INIT_SQL ?? "").trim();
    try {
        const db = await getPrisma();
        const { created, source } = await ensureDesktopDatabase(db, initSql, (process.env.DESKTOP_MIGRATIONS_DIR ?? "").trim());
        console.log("[desktop] dữ liệu tại " + paths.appDataDir +
            (created ? " (đã tạo cơ sở dữ liệu lần đầu bằng " + source + ")" : ""));
    }
    catch (err) {
        console.error("[desktop] không khởi tạo được cơ sở dữ liệu:", recordDatabaseError(err, paths.logFile));
    }
}
const { createApp } = await import("./app.js");
const { env, assertProductionSecrets } = await import("./config/env.js");
assertProductionSecrets();
const onListen = () => {
    console.log("[api] listening on :" + env.port + " mode=" + env.appMode +
        (isDesktopMode() ? " desktop (127.0.0.1)" : "") + " tz=" + env.defaultTimezone);
};
if (isDesktopMode())
    createApp().listen(env.port, "127.0.0.1", onListen);
else
    createApp().listen(env.port, onListen);
if (isDesktopMode()) {
    // Lịch đăng + đồng bộ insights chạy ngay trong tiến trình này; app thu
    // xuống khay hệ thống vẫn đăng bài đúng giờ, tắt máy thì đăng bù khi mở.
    const { getPrisma } = await import("./config/prisma.js");
    const { startDesktopScheduler } = await import("./desktop/desktopScheduler.js");
    const scheduler = startDesktopScheduler(() => getPrisma());
    void scheduler.tickNow(); // đăng bù ngay các bài quá hạn lúc mở app
    const { syncAllOrganizations } = await import("./modules/analytics/analytics.service.js");
    const hours = Number(process.env.INSIGHTS_SYNC_INTERVAL_HOURS ?? 6);
    if (Number.isFinite(hours) && hours > 0) {
        const timer = setInterval(() => {
            getPrisma().then((db) => syncAllOrganizations(db))
                .then((r) => console.log("[desktop] insights sync:", JSON.stringify(r)))
                .catch((err) => console.error("[desktop] insights sync lỗi:", err instanceof Error ? err.message : "unknown"));
        }, hours * 3600 * 1000);
        timer.unref?.();
    }
}
