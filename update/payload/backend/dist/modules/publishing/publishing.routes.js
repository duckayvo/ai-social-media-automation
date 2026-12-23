import { Router } from "express";
import { databaseConfigured, getPrisma } from "../../config/prisma.js";
import { requireAuth, requirePermission } from "../../middleware/auth.js";
import { ValidationError } from "../posts/postValidation.js";
import { getQueueAdapter } from "../../queues/publishingQueue.js";
import { cancelSchedule, listFailedJobs, listPublishingLogs, listSchedules, publishNow, rescheduleSchedule, retryJob, retrySchedule, schedulePost, setCampaignPaused, } from "./publishing.service.js";
// Phase 5 — scheduling + publishing API.
// RBAC: content:publish (Super Admin/Admin/Marketing Manager) for publish-now,
// manual retry and campaign pause/resume. content:schedule additionally
// includes Content Creator (schedule/cancel/reschedule, but NOT publish-now).
// Viewer: read-only calendar/logs via content:view.
export const publishingRouter = Router();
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
    console.error("[publishing] error", err instanceof Error ? err.message : "unknown");
    res.status(500).json({ error: "Đã xảy ra lỗi máy chủ" });
}
const str = (v) => (typeof v === "string" && v ? v : undefined);
publishingRouter.post("/posts/:id/publish-now", requireAuth, requirePermission("content:publish"), requireDatabase, async (req, res) => {
    try {
        const targetIds = Array.isArray(req.body?.targetIds)
            ? req.body.targetIds.filter((t) => typeof t === "string") : undefined;
        const result = await publishNow(await getPrisma(), {
            organizationId: req.auth.organizationId, userId: req.auth.userId,
            postId: req.params.id, targetIds,
        });
        if (!result) {
            res.status(404).json({ error: "Không tìm thấy bài viết trong tổ chức của bạn" });
            return;
        }
        res.json(result);
    }
    catch (err) {
        handleError(res, err);
    }
});
publishingRouter.post("/posts/:id/schedule", requireAuth, requirePermission("content:schedule"), requireDatabase, async (req, res) => {
    try {
        const result = await schedulePost(await getPrisma(), {
            organizationId: req.auth.organizationId, userId: req.auth.userId,
            postId: req.params.id, input: req.body,
        });
        if (!result) {
            res.status(404).json({ error: "Không tìm thấy bài viết trong tổ chức của bạn" });
            return;
        }
        res.status(201).json(result);
    }
    catch (err) {
        handleError(res, err);
    }
});
publishingRouter.get("/schedules", requireAuth, requirePermission("content:view"), requireDatabase, async (req, res) => {
    try {
        res.json(await listSchedules(await getPrisma(), {
            organizationId: req.auth.organizationId,
            from: str(req.query.from), to: str(req.query.to), status: str(req.query.status),
        }));
    }
    catch (err) {
        handleError(res, err);
    }
});
publishingRouter.post("/schedules/:id/cancel", requireAuth, requirePermission("content:schedule"), requireDatabase, async (req, res) => {
    try {
        const result = await cancelSchedule(await getPrisma(), {
            organizationId: req.auth.organizationId, userId: req.auth.userId, id: req.params.id,
        });
        if (!result) {
            res.status(404).json({ error: "Không tìm thấy lịch đăng trong tổ chức của bạn" });
            return;
        }
        res.json(result);
    }
    catch (err) {
        handleError(res, err);
    }
});
publishingRouter.post("/schedules/:id/reschedule", requireAuth, requirePermission("content:schedule"), requireDatabase, async (req, res) => {
    try {
        const result = await rescheduleSchedule(await getPrisma(), {
            organizationId: req.auth.organizationId, userId: req.auth.userId,
            id: req.params.id, input: req.body,
        });
        if (!result) {
            res.status(404).json({ error: "Không tìm thấy lịch đăng trong tổ chức của bạn" });
            return;
        }
        res.json(result);
    }
    catch (err) {
        handleError(res, err);
    }
});
publishingRouter.post("/schedules/:id/retry", requireAuth, requirePermission("content:publish"), requireDatabase, async (req, res) => {
    try {
        const result = await retrySchedule(await getPrisma(), {
            organizationId: req.auth.organizationId, userId: req.auth.userId,
            id: req.params.id, confirmUnknown: req.body?.confirmUnknown === true,
        });
        if (!result) {
            res.status(404).json({ error: "Không tìm thấy lịch đăng trong tổ chức của bạn" });
            return;
        }
        res.json(result);
    }
    catch (err) {
        handleError(res, err);
    }
});
publishingRouter.get("/publishing/logs", requireAuth, requirePermission("content:view"), requireDatabase, async (req, res) => {
    try {
        res.json(await listPublishingLogs(await getPrisma(), req.auth.organizationId, Number(req.query.limit ?? 100) || 100));
    }
    catch (err) {
        handleError(res, err);
    }
});
publishingRouter.get("/publishing/failed-jobs", requireAuth, requirePermission("content:view"), requireDatabase, async (req, res) => {
    try {
        res.json(await listFailedJobs(await getPrisma(), req.auth.organizationId));
    }
    catch (err) {
        handleError(res, err);
    }
});
publishingRouter.post("/publishing/jobs/:id/retry", requireAuth, requirePermission("content:publish"), requireDatabase, async (req, res) => {
    try {
        const result = await retryJob(await getPrisma(), {
            organizationId: req.auth.organizationId, userId: req.auth.userId,
            jobId: req.params.id, confirmUnknown: req.body?.confirmUnknown === true,
        });
        if (!result) {
            res.status(404).json({ error: "Không tìm thấy job đăng bài trong tổ chức của bạn" });
            return;
        }
        res.json(result);
    }
    catch (err) {
        handleError(res, err);
    }
});
publishingRouter.get("/publishing/worker-health", requireAuth, requirePermission("content:view"), async (_req, res) => {
    const health = await getQueueAdapter().health();
    res.json({ worker: health.ok ? "ok" : "unavailable", messageVi: health.messageVi,
        databaseConfigured: databaseConfigured() });
});
publishingRouter.post("/campaigns/:id/pause", requireAuth, requirePermission("content:publish"), requireDatabase, async (req, res) => {
    try {
        const result = await setCampaignPaused(await getPrisma(), {
            organizationId: req.auth.organizationId, userId: req.auth.userId,
            campaignId: req.params.id, paused: true,
        });
        if (!result) {
            res.status(404).json({ error: "Không tìm thấy chiến dịch trong tổ chức của bạn" });
            return;
        }
        res.json(result);
    }
    catch (err) {
        handleError(res, err);
    }
});
publishingRouter.post("/campaigns/:id/resume", requireAuth, requirePermission("content:publish"), requireDatabase, async (req, res) => {
    try {
        const result = await setCampaignPaused(await getPrisma(), {
            organizationId: req.auth.organizationId, userId: req.auth.userId,
            campaignId: req.params.id, paused: false,
        });
        if (!result) {
            res.status(404).json({ error: "Không tìm thấy chiến dịch trong tổ chức của bạn" });
            return;
        }
        res.json(result);
    }
    catch (err) {
        handleError(res, err);
    }
});
