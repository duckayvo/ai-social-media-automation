import { Router } from "express";
import { Redis } from "ioredis";
import { databaseConfigured, getPrisma } from "../../config/prisma.js";
import { env } from "../../config/env.js";
import { metaConfigured } from "../facebook/metaConfig.js";
import { aiConfigured } from "../ai/aiConfig.js";
import { isDesktopMode } from "../../desktop/desktopConfig.js";
export const healthRouter = Router();
export const WORKER_HEARTBEAT_KEY = "asma:worker:heartbeat";
function withTimeout(p, ms) {
    return Promise.race([p, new Promise((_r, reject) => setTimeout(() => reject(new Error("timeout")), ms))]);
}
async function checkDatabase() {
    if (!databaseConfigured())
        return { status: "not_configured", detailVi: "Chưa cấu hình DATABASE_URL" };
    try {
        const prisma = await getPrisma();
        await withTimeout(prisma.$queryRaw `SELECT 1`, 2000);
        return { status: "ok" };
    }
    catch {
        return { status: "error", detailVi: isDesktopMode() ? "Không mở được cơ sở dữ liệu SQLite trên máy" : "Không kết nối được PostgreSQL" };
    }
}
async function checkRedisAndWorker() {
    const client = new Redis(env.redisUrl, {
        lazyConnect: true, connectTimeout: 1500, maxRetriesPerRequest: 1, enableOfflineQueue: false,
    });
    client.on("error", () => undefined);
    try {
        await withTimeout(client.connect(), 2000);
        await withTimeout(client.ping(), 1500);
        const heartbeat = await withTimeout(client.get(WORKER_HEARTBEAT_KEY), 1500);
        const ageMs = heartbeat ? Date.now() - Number(heartbeat) : Number.POSITIVE_INFINITY;
        const worker = heartbeat && ageMs < 90_000
            ? { status: "ok", lastHeartbeatAt: new Date(Number(heartbeat)).toISOString() }
            : { status: "unknown", detailVi: "Chưa thấy nhịp tim worker trong 90 giây (worker chưa chạy hoặc mới khởi động)",
                ...(heartbeat ? { lastHeartbeatAt: new Date(Number(heartbeat)).toISOString() } : {}) };
        return { redis: { status: "ok" }, worker };
    }
    catch {
        return {
            redis: { status: "error", detailVi: "Không kết nối được Redis" },
            worker: { status: "unknown", detailVi: "Không kiểm tra được worker vì Redis lỗi" },
        };
    }
    finally {
        client.disconnect();
    }
}
// GET /api/health — kiểm tra sâu: DB, Redis, nhịp tim worker (Phase 8).
// Trả 200 khi ứng dụng sống (kể cả degraded) để Docker healthcheck không
// restart vòng lặp vì DB tạm lỗi; giám sát ngoài đọc trường status/checks.
healthRouter.get("/health", async (_req, res) => {
    if (isDesktopMode()) {
        // Bản Windows: SQLite + scheduler trong tiến trình, không Redis/worker riêng.
        const database = await checkDatabase();
        res.json({
            status: database.status === "error" ? "degraded" : "ok",
            service: "ai-social-media-automation-desktop",
            mode: env.appMode, desktop: true,
            databaseConfigured: databaseConfigured(),
            metaIntegration: metaConfigured() ? "configured" : "not_configured",
            aiIntegration: aiConfigured() ? "configured" : "not_configured",
            checks: { database,
                redis: { status: "not_configured", detailVi: "Bản Windows không dùng Redis" },
                worker: { status: "ok", detailVi: "Lịch đăng chạy ngay trong app; máy tắt thì đăng bù khi mở app" } },
            timestamp: new Date().toISOString(),
        });
        return;
    }
    const [database, rw] = await Promise.all([checkDatabase(), checkRedisAndWorker()]);
    const degraded = [database, rw.redis].some((c) => c.status === "error");
    res.json({
        status: degraded ? "degraded" : "ok",
        service: "ai-social-media-automation-backend",
        mode: env.appMode, // demo | development | production — never disguised
        databaseConfigured: databaseConfigured(),
        metaIntegration: metaConfigured() ? "configured" : "not_configured",
        aiIntegration: aiConfigured() ? "configured" : "not_configured",
        checks: { database, redis: rw.redis, worker: rw.worker },
        timestamp: new Date().toISOString(),
    });
});
// Liveness tối giản cho reverse proxy/uptime bên ngoài.
healthRouter.get("/health/live", (_req, res) => {
    res.json({ status: "ok", timestamp: new Date().toISOString() });
});
