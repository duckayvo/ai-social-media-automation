import { Router } from "express";
import { databaseConfigured, getPrisma } from "../../config/prisma.js";
import { requireAuth, requirePermission } from "../../middleware/auth.js";
import { ValidationError } from "../posts/postValidation.js";
import { exportAnalyticsCsv, getCampaignComparison, getCategoryComparison, getOverview, getPageComparison, getTimeseries, getTopPosts, syncInsights, } from "./analytics.service.js";
import { listActivityLogs, listNotifications, markAllNotificationsRead, markNotificationRead, } from "../notifications/notifications.service.js";
// Phase 6 — analytics + notifications + activity log API.
// Reads: analytics:view (all roles incl. Viewer). Sync from Meta:
// facebook:manage (Super Admin/Admin/Marketing Manager) because it uses
// Page tokens. Everything org-scoped; unavailable metrics stay null.
export const analyticsRouter = Router();
function requireDatabase(_req, res, next) {
    if (!databaseConfigured()) {
        res.status(503).json({ error: "Máy chủ chưa cấu hình cơ sở dữ liệu (DATABASE_URL). Xem DEPLOYMENT.md." });
        return;
    }
    next();
}
function handleError(res, err) {
    if (err instanceof ValidationError) {
        res.status(err.status).json({ error: err.message });
        return;
    }
    console.error("[analytics] error", err instanceof Error ? err.message : "unknown");
    res.status(500).json({ error: "Đã xảy ra lỗi máy chủ" });
}
const str = (v) => (typeof v === "string" && v ? v : undefined);
const range = (req) => ({ from: str(req.query.from), to: str(req.query.to) });
analyticsRouter.get("/analytics/overview", requireAuth, requirePermission("analytics:view"), requireDatabase, async (req, res) => {
    try {
        res.json(await getOverview(await getPrisma(), req.auth.organizationId, range(req)));
    }
    catch (err) {
        handleError(res, err);
    }
});
analyticsRouter.get("/analytics/pages", requireAuth, requirePermission("analytics:view"), requireDatabase, async (req, res) => {
    try {
        res.json({ pages: await getPageComparison(await getPrisma(), req.auth.organizationId, range(req)) });
    }
    catch (err) {
        handleError(res, err);
    }
});
analyticsRouter.get("/analytics/categories", requireAuth, requirePermission("analytics:view"), requireDatabase, async (req, res) => {
    try {
        res.json({ categories: await getCategoryComparison(await getPrisma(), req.auth.organizationId, range(req)) });
    }
    catch (err) {
        handleError(res, err);
    }
});
analyticsRouter.get("/analytics/campaigns", requireAuth, requirePermission("analytics:view"), requireDatabase, async (req, res) => {
    try {
        res.json({ campaigns: await getCampaignComparison(await getPrisma(), req.auth.organizationId, range(req)) });
    }
    catch (err) {
        handleError(res, err);
    }
});
analyticsRouter.get("/analytics/timeseries", requireAuth, requirePermission("analytics:view"), requireDatabase, async (req, res) => {
    try {
        res.json(await getTimeseries(await getPrisma(), req.auth.organizationId, { ...range(req), granularity: str(req.query.granularity) }));
    }
    catch (err) {
        handleError(res, err);
    }
});
analyticsRouter.get("/analytics/posts", requireAuth, requirePermission("analytics:view"), requireDatabase, async (req, res) => {
    try {
        res.json({ posts: await getTopPosts(await getPrisma(), req.auth.organizationId, { ...range(req), limit: Number(req.query.limit ?? 20) || 20 }) });
    }
    catch (err) {
        handleError(res, err);
    }
});
analyticsRouter.get("/analytics/export.csv", requireAuth, requirePermission("analytics:view"), requireDatabase, async (req, res) => {
    try {
        const csv = await exportAnalyticsCsv(await getPrisma(), req.auth.organizationId, range(req));
        res.setHeader("Content-Type", "text/csv; charset=utf-8");
        res.setHeader("Content-Disposition", "attachment; filename=\"bao-cao-hieu-qua.csv\"");
        res.send(csv);
    }
    catch (err) {
        handleError(res, err);
    }
});
analyticsRouter.post("/analytics/sync", requireAuth, requirePermission("facebook:manage"), requireDatabase, async (req, res) => {
    try {
        res.json(await syncInsights(await getPrisma(), {
            organizationId: req.auth.organizationId, userId: req.auth.userId,
        }));
    }
    catch (err) {
        handleError(res, err);
    }
});
// Notifications (Module 11): any authenticated member sees org + own notices.
analyticsRouter.get("/notifications", requireAuth, requireDatabase, async (req, res) => {
    try {
        res.json(await listNotifications(await getPrisma(), {
            organizationId: req.auth.organizationId, userId: req.auth.userId,
            unreadOnly: req.query.unreadOnly === "true",
            limit: Number(req.query.limit ?? 50) || 50,
        }));
    }
    catch (err) {
        handleError(res, err);
    }
});
analyticsRouter.post("/notifications/:id/read", requireAuth, requireDatabase, async (req, res) => {
    try {
        const ok = await markNotificationRead(await getPrisma(), {
            organizationId: req.auth.organizationId, userId: req.auth.userId, id: req.params.id,
        });
        if (!ok) {
            res.status(404).json({ error: "Không tìm thấy thông báo" });
            return;
        }
        res.json({ ok: true });
    }
    catch (err) {
        handleError(res, err);
    }
});
analyticsRouter.post("/notifications/read-all", requireAuth, requireDatabase, async (req, res) => {
    try {
        const count = await markAllNotificationsRead(await getPrisma(), {
            organizationId: req.auth.organizationId, userId: req.auth.userId,
        });
        res.json({ ok: true, count });
    }
    catch (err) {
        handleError(res, err);
    }
});
// Activity log: analytics:view (Viewer can audit own organization activity).
analyticsRouter.get("/activity-logs", requireAuth, requirePermission("analytics:view"), requireDatabase, async (req, res) => {
    try {
        res.json(await listActivityLogs(await getPrisma(), {
            organizationId: req.auth.organizationId,
            action: str(req.query.action), status: str(req.query.status),
            page: Number(req.query.page ?? 1) || 1, pageSize: Number(req.query.pageSize ?? 50) || 50,
        }));
    }
    catch (err) {
        handleError(res, err);
    }
});
