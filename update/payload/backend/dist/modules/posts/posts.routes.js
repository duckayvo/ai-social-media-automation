import { Router } from "express";
import { databaseConfigured, getPrisma } from "../../config/prisma.js";
import { requireAuth, requirePermission } from "../../middleware/auth.js";
import { CONTENT_CATEGORIES, ValidationError } from "./postValidation.js";
import { createCampaign, createPost, deletePost, duplicatePost, getPost, listCampaigns, listPosts, updatePost, } from "./posts.service.js";
// Phase 3 — content management. Drafts/planned only; no publishing here.
export const postsRouter = Router();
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
    console.error("[posts] error", err instanceof Error ? err.message : "unknown");
    res.status(500).json({ error: "Đã xảy ra lỗi máy chủ" });
}
const str = (v) => (typeof v === "string" && v ? v : undefined);
const num = (v) => (typeof v === "string" && v ? Number(v) : undefined);
postsRouter.get("/categories", requireAuth, (_req, res) => {
    res.json({ categories: CONTENT_CATEGORIES });
});
postsRouter.get("/campaigns", requireAuth, requirePermission("content:view"), requireDatabase, async (req, res) => {
    try {
        res.json({ campaigns: await listCampaigns(await getPrisma(), req.auth.organizationId) });
    }
    catch (err) {
        handleError(res, err);
    }
});
postsRouter.post("/campaigns", requireAuth, requirePermission("content:create"), requireDatabase, async (req, res) => {
    try {
        const campaign = await createCampaign(await getPrisma(), {
            organizationId: req.auth.organizationId, userId: req.auth.userId, input: req.body,
        });
        res.status(201).json({ campaign });
    }
    catch (err) {
        handleError(res, err);
    }
});
postsRouter.get("/", requireAuth, requirePermission("content:view"), requireDatabase, async (req, res) => {
    try {
        res.json(await listPosts(await getPrisma(), {
            organizationId: req.auth.organizationId,
            search: str(req.query.search), status: str(req.query.status),
            category: str(req.query.category), campaignId: str(req.query.campaignId),
            page: num(req.query.page), pageSize: num(req.query.pageSize),
        }));
    }
    catch (err) {
        handleError(res, err);
    }
});
postsRouter.post("/", requireAuth, requirePermission("content:create"), requireDatabase, async (req, res) => {
    try {
        const result = await createPost(await getPrisma(), {
            organizationId: req.auth.organizationId, userId: req.auth.userId, input: req.body,
        });
        res.status(201).json(result);
    }
    catch (err) {
        handleError(res, err);
    }
});
postsRouter.get("/:id", requireAuth, requirePermission("content:view"), requireDatabase, async (req, res) => {
    try {
        const post = await getPost(await getPrisma(), req.auth.organizationId, req.params.id);
        if (!post) {
            res.status(404).json({ error: "Không tìm thấy bài viết trong tổ chức của bạn" });
            return;
        }
        res.json({ post });
    }
    catch (err) {
        handleError(res, err);
    }
});
postsRouter.put("/:id", requireAuth, requirePermission("content:edit"), requireDatabase, async (req, res) => {
    try {
        const result = await updatePost(await getPrisma(), {
            organizationId: req.auth.organizationId, userId: req.auth.userId,
            id: req.params.id, input: req.body,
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
postsRouter.post("/:id/duplicate", requireAuth, requirePermission("content:create"), requireDatabase, async (req, res) => {
    try {
        const post = await duplicatePost(await getPrisma(), {
            organizationId: req.auth.organizationId, userId: req.auth.userId, id: req.params.id,
        });
        if (!post) {
            res.status(404).json({ error: "Không tìm thấy bài viết trong tổ chức của bạn" });
            return;
        }
        res.status(201).json({ post });
    }
    catch (err) {
        handleError(res, err);
    }
});
postsRouter.delete("/:id", requireAuth, requirePermission("content:delete"), requireDatabase, async (req, res) => {
    try {
        const result = await deletePost(await getPrisma(), {
            organizationId: req.auth.organizationId, userId: req.auth.userId, id: req.params.id,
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
