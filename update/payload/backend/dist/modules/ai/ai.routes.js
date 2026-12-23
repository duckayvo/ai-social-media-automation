import { Router } from "express";
import { databaseConfigured, getPrisma } from "../../config/prisma.js";
import { requireAuth, requirePermission } from "../../middleware/auth.js";
import { TONES, validateCalendarInput, validateGenerateInput, ValidationError } from "./aiValidation.js";
import { aiStatus, getAiConfig, AI_NOT_CONFIGURED_MESSAGE } from "./aiConfig.js";
import { AiProviderError } from "./aiProvider.js";
import { checkClaims } from "./claimChecker.js";
import { buildCalendarSuggestions } from "./calendarSuggestions.js";
import { createBrandProfile, deleteBrandProfile, generateContent, getBrandProfile, listBrandProfiles, listGenerationHistory, profileFacts, resolveProfileAndPage, updateBrandProfile, } from "./ai.service.js";
// Phase 4 — AI content generation + brand profiles + claim checker +
// calendar suggestions. No publishing/scheduling here (Phase 5).
// Without AI_API_KEY, generation returns an honest 503 — never fake AI output.
export const aiRouter = Router();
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
    if (err instanceof AiProviderError) {
        res.status(err.status).json({ error: err.message });
        return;
    }
    console.error("[ai] error", err instanceof Error ? err.message : "unknown");
    res.status(500).json({ error: "Đã xảy ra lỗi máy chủ" });
}
aiRouter.get("/status", requireAuth, requirePermission("ai:view"), (_req, res) => {
    res.json({ ...aiStatus(), tones: TONES });
});
aiRouter.get("/brand-profiles", requireAuth, requirePermission("ai:view"), requireDatabase, async (req, res) => {
    try {
        res.json({ brandProfiles: await listBrandProfiles(await getPrisma(), req.auth.organizationId) });
    }
    catch (err) {
        handleError(res, err);
    }
});
aiRouter.post("/brand-profiles", requireAuth, requirePermission("ai:configure"), requireDatabase, async (req, res) => {
    try {
        const brandProfile = await createBrandProfile(await getPrisma(), {
            organizationId: req.auth.organizationId, userId: req.auth.userId, input: req.body,
        });
        res.status(201).json({ brandProfile });
    }
    catch (err) {
        handleError(res, err);
    }
});
aiRouter.get("/brand-profiles/:id", requireAuth, requirePermission("ai:view"), requireDatabase, async (req, res) => {
    try {
        const brandProfile = await getBrandProfile(await getPrisma(), req.auth.organizationId, req.params.id);
        if (!brandProfile) {
            res.status(404).json({ error: "Không tìm thấy hồ sơ thương hiệu trong tổ chức của bạn" });
            return;
        }
        res.json({ brandProfile });
    }
    catch (err) {
        handleError(res, err);
    }
});
aiRouter.put("/brand-profiles/:id", requireAuth, requirePermission("ai:configure"), requireDatabase, async (req, res) => {
    try {
        const brandProfile = await updateBrandProfile(await getPrisma(), {
            organizationId: req.auth.organizationId, userId: req.auth.userId,
            id: req.params.id, input: req.body,
        });
        if (!brandProfile) {
            res.status(404).json({ error: "Không tìm thấy hồ sơ thương hiệu trong tổ chức của bạn" });
            return;
        }
        res.json({ brandProfile });
    }
    catch (err) {
        handleError(res, err);
    }
});
aiRouter.delete("/brand-profiles/:id", requireAuth, requirePermission("ai:configure"), requireDatabase, async (req, res) => {
    try {
        const result = await deleteBrandProfile(await getPrisma(), {
            organizationId: req.auth.organizationId, userId: req.auth.userId, id: req.params.id,
        });
        if (!result) {
            res.status(404).json({ error: "Không tìm thấy hồ sơ thương hiệu trong tổ chức của bạn" });
            return;
        }
        res.json(result);
    }
    catch (err) {
        handleError(res, err);
    }
});
// Order matters: validate input -> honest not-configured 503 -> database.
// This way "Chưa cấu hình AI" is reported truthfully even before DB setup.
aiRouter.post("/generate", requireAuth, requirePermission("ai:generate"), async (req, res) => {
    try {
        validateGenerateInput(req.body);
        const config = getAiConfig();
        if (!config) {
            res.status(503).json({ error: AI_NOT_CONFIGURED_MESSAGE });
            return;
        }
        if (!databaseConfigured()) {
            res.status(503).json({ error: "Máy chủ chưa cấu hình cơ sở dữ liệu (DATABASE_URL). Xem DEPLOYMENT.md." });
            return;
        }
        const result = await generateContent(await getPrisma(), config, {
            organizationId: req.auth.organizationId, userId: req.auth.userId, input: req.body,
        });
        res.json(result);
    }
    catch (err) {
        handleError(res, err);
    }
});
aiRouter.post("/claim-check", requireAuth, requirePermission("ai:view"), (req, res) => {
    const text = req.body?.text;
    const forbidden = req.body?.forbiddenExpressions;
    if (typeof text !== "string" || !text.trim()) {
        res.status(400).json({ error: "Thiếu nội dung cần kiểm tra claim" });
        return;
    }
    if (text.length > 20000) {
        res.status(400).json({ error: "Nội dung cần kiểm tra quá dài (tối đa 20000 ký tự)" });
        return;
    }
    const warnings = checkClaims(text, typeof forbidden === "string" ? forbidden : null);
    res.json({
        warnings,
        noteVi: warnings.length
            ? "Có cảnh báo claim cần bạn kiểm chứng trước khi đăng. Hệ thống chỉ cảnh báo, không tự sửa nội dung."
            : "Không phát hiện mẫu claim rủi ro theo danh sách kiểm tra. Đây không phải bảo đảm nội dung đúng — bạn vẫn cần đối chiếu dữ kiện thật.",
    });
});
// Suggestions are deterministic (no AI key needed). With a profile/Page id,
// org ownership is verified against the database first.
aiRouter.post("/calendar-suggestions", requireAuth, requirePermission("ai:view"), async (req, res) => {
    try {
        const input = validateCalendarInput(req.body);
        let profile = null;
        if (input.brandProfileId || input.facebookPageId) {
            if (!databaseConfigured()) {
                res.status(503).json({ error: "Máy chủ chưa cấu hình cơ sở dữ liệu (DATABASE_URL). Xem DEPLOYMENT.md." });
                return;
            }
            const resolved = await resolveProfileAndPage(await getPrisma(), req.auth.organizationId, input.facebookPageId, input.brandProfileId);
            profile = resolved.profile;
        }
        res.json(buildCalendarSuggestions(input, profileFacts(profile)));
    }
    catch (err) {
        handleError(res, err);
    }
});
aiRouter.get("/history", requireAuth, requirePermission("ai:view"), requireDatabase, async (req, res) => {
    try {
        const limit = typeof req.query.limit === "string" ? Number(req.query.limit) : undefined;
        res.json({ history: await listGenerationHistory(await getPrisma(), req.auth.organizationId, limit) });
    }
    catch (err) {
        handleError(res, err);
    }
});
