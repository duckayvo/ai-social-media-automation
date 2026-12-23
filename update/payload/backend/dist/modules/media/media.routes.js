import express, { Router } from "express";
import { databaseConfigured, getPrisma } from "../../config/prisma.js";
import { requireAuth, requirePermission } from "../../middleware/auth.js";
import { ValidationError } from "../posts/postValidation.js";
import { mediaLimitsFromEnv } from "./mediaValidation.js";
import { storageConfigFromEnv, storageReady } from "./mediaStorage.js";
import { deleteMedia, getMediaFile, listMedia, renameMedia, uploadMedia } from "./media.service.js";
// Phase 3 — media library. Upload is a raw-body POST (file bytes as body,
// metadata in headers/query) so no multipart dependency is needed; strict
// type/size/magic-byte validation happens in mediaValidation.ts.
export const mediaRouter = Router();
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
    console.error("[media] error", err instanceof Error ? err.message : "unknown");
    res.status(500).json({ error: "Đã xảy ra lỗi máy chủ" });
}
const str = (v) => (typeof v === "string" && v ? v : undefined);
const num = (v) => (typeof v === "string" && v ? Number(v) : undefined);
mediaRouter.get("/storage-status", requireAuth, requirePermission("media:view"), (_req, res) => {
    const config = storageConfigFromEnv();
    const ready = storageReady(config);
    const limits = mediaLimitsFromEnv();
    res.json({
        provider: config.provider, ready: ready.ready, messageVi: ready.messageVi,
        maxImageMb: Math.round(limits.maxImageBytes / 1024 / 1024),
        maxVideoMb: Math.round(limits.maxVideoBytes / 1024 / 1024),
    });
});
mediaRouter.get("/", requireAuth, requirePermission("media:view"), requireDatabase, async (req, res) => {
    try {
        res.json(await listMedia(await getPrisma(), {
            organizationId: req.auth.organizationId,
            search: str(req.query.search), mediaType: str(req.query.mediaType),
            folder: str(req.query.folder), tag: str(req.query.tag),
            brandTag: str(req.query.brandTag), productTag: str(req.query.productTag),
            campaignId: str(req.query.campaignId),
            page: num(req.query.page), pageSize: num(req.query.pageSize),
        }));
    }
    catch (err) {
        handleError(res, err);
    }
});
// Raw body capped at the configured video limit; oversize -> Vietnamese 413.
const rawUpload = express.raw({
    type: () => true,
    limit: mediaLimitsFromEnv().maxVideoBytes,
});
mediaRouter.post("/upload", requireAuth, requirePermission("media:manage"), requireDatabase, (req, res, next) => rawUpload(req, res, (err) => {
    if (err) {
        res.status(413).json({ error: "Tệp vượt quá dung lượng tối đa cho phép tải lên" });
        return;
    }
    next();
}), async (req, res) => {
    try {
        const fileName = decodeURIComponent(req.header("x-file-name") ?? "");
        if (!fileName) {
            res.status(400).json({ error: "Thiếu tên tệp (header X-File-Name)" });
            return;
        }
        const body = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
        const result = await uploadMedia(await getPrisma(), {
            organizationId: req.auth.organizationId, userId: req.auth.userId,
            fileName, mimeType: req.header("content-type") ?? "", body,
            folder: str(req.query.folder), tags: str(req.query.tags),
            brandTag: str(req.query.brandTag), productTag: str(req.query.productTag),
            campaignId: str(req.query.campaignId), facebookPageId: str(req.query.facebookPageId),
        });
        res.status(201).json(result);
    }
    catch (err) {
        handleError(res, err);
    }
});
// Authenticated, org-checked file delivery — no public/unrestricted paths.
mediaRouter.get("/:id/file", requireAuth, requirePermission("media:view"), requireDatabase, async (req, res) => {
    try {
        const file = await getMediaFile(await getPrisma(), req.auth.organizationId, req.params.id);
        if (!file) {
            res.status(404).json({ error: "Không tìm thấy tệp trong kho media của tổ chức của bạn" });
            return;
        }
        res.setHeader("Content-Type", file.mimeType);
        res.setHeader("Content-Disposition", "inline; filename*=UTF-8''" + encodeURIComponent(file.fileName));
        res.setHeader("Cache-Control", "private, max-age=300");
        res.setHeader("X-Content-Type-Options", "nosniff");
        res.setHeader("Content-Security-Policy", "default-src 'none'; sandbox");
        res.send(file.body);
    }
    catch (err) {
        handleError(res, err);
    }
});
mediaRouter.put("/:id", requireAuth, requirePermission("media:manage"), requireDatabase, async (req, res) => {
    try {
        const media = await renameMedia(await getPrisma(), {
            organizationId: req.auth.organizationId, userId: req.auth.userId,
            id: req.params.id, input: req.body,
        });
        if (!media) {
            res.status(404).json({ error: "Không tìm thấy tệp trong kho media của tổ chức của bạn" });
            return;
        }
        res.json({ media });
    }
    catch (err) {
        handleError(res, err);
    }
});
mediaRouter.delete("/:id", requireAuth, requirePermission("media:manage"), requireDatabase, async (req, res) => {
    try {
        const result = await deleteMedia(await getPrisma(), {
            organizationId: req.auth.organizationId, userId: req.auth.userId, id: req.params.id,
        });
        if (!result) {
            res.status(404).json({ error: "Không tìm thấy tệp trong kho media của tổ chức của bạn" });
            return;
        }
        res.json(result);
    }
    catch (err) {
        handleError(res, err);
    }
});
