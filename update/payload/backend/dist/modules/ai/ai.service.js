// Phase 4 — brand profiles + AI generation service. Every query is
// organization-scoped; cross-org Page/profile access is rejected.
// Generation history stores inputs/outputs metadata org-scoped — never the
// API key. Nothing here publishes or schedules anything.
import { categoryLabelVi } from "../posts/postValidation.js";
import { createNotification } from "../../utils/notify.js";
import { validateBrandProfileInput, validateGenerateInput, ValidationError, } from "./aiValidation.js";
import { buildPrompt } from "./promptBuilder.js";
import { callAiProvider, parseVariants, AiProviderError } from "./aiProvider.js";
import { checkClaims } from "./claimChecker.js";
export function brandProfileToDto(profile) {
    return {
        id: profile.id,
        facebookPageId: profile.facebookPageId,
        pageName: profile.page?.name ?? null,
        brandName: profile.brandName,
        industry: profile.industry,
        targetCustomers: profile.targetCustomers,
        positioning: profile.positioning,
        toneOfVoice: profile.toneOfVoice,
        productInfo: profile.productInfo,
        forbiddenExpressions: profile.forbiddenExpressions,
        preferredExpressions: profile.preferredExpressions,
        contactInfo: profile.contactInfo,
        website: profile.website,
        defaultHashtags: Array.isArray(profile.defaultHashtags) ? profile.defaultHashtags : [],
        defaultCta: profile.defaultCta ?? null,
        language: profile.language ?? "vi",
        isOrgDefault: profile.isOrgDefault ?? false,
        createdAt: profile.createdAt ? new Date(profile.createdAt).toISOString() : null,
        updatedAt: profile.updatedAt ? new Date(profile.updatedAt).toISOString() : null,
    };
}
const PROFILE_INCLUDE = { page: { select: { id: true, name: true } } };
async function assertPageInOrg(db, organizationId, facebookPageId) {
    if (!facebookPageId)
        return null;
    const page = await db.facebookPage.findFirst({
        where: { id: facebookPageId, organizationId, deletedAt: null },
        select: { id: true, name: true },
    });
    if (!page)
        throw new ValidationError("Fanpage không thuộc tổ chức của bạn hoặc chưa được kết nối");
    return page;
}
async function assertProfileSlotFree(db, organizationId, facebookPageId, isOrgDefault, excludeId) {
    if (facebookPageId) {
        const existing = await db.brandProfile.findFirst({
            where: { organizationId, facebookPageId, deletedAt: null },
        });
        if (existing && existing.id !== excludeId) {
            throw new ValidationError("Fanpage này đã có hồ sơ thương hiệu — hãy sửa hồ sơ hiện có");
        }
    }
    if (isOrgDefault) {
        const existing = await db.brandProfile.findFirst({
            where: { organizationId, isOrgDefault: true, deletedAt: null },
        });
        if (existing && existing.id !== excludeId) {
            throw new ValidationError("Tổ chức đã có hồ sơ thương hiệu mặc định — hãy sửa hồ sơ hiện có");
        }
    }
}
export async function listBrandProfiles(db, organizationId) {
    const profiles = await db.brandProfile.findMany({
        where: { organizationId, deletedAt: null },
        include: PROFILE_INCLUDE,
        orderBy: { createdAt: "asc" },
    });
    return profiles.map(brandProfileToDto);
}
export async function getBrandProfile(db, organizationId, id) {
    const profile = await db.brandProfile.findFirst({
        where: { id, organizationId, deletedAt: null },
        include: PROFILE_INCLUDE,
    });
    return profile ? brandProfileToDto(profile) : null;
}
export async function createBrandProfile(db, args) {
    const input = validateBrandProfileInput(args.input);
    await assertPageInOrg(db, args.organizationId, input.facebookPageId);
    await assertProfileSlotFree(db, args.organizationId, input.facebookPageId, input.isOrgDefault);
    const profile = await db.brandProfile.create({
        data: { organizationId: args.organizationId, ...input },
        include: PROFILE_INCLUDE,
    });
    await db.auditLog.create({ data: {
            organizationId: args.organizationId, userId: args.userId,
            action: "ai.brand_profile.create", status: "SUCCESS",
            details: { brandProfileId: profile.id, facebookPageId: input.facebookPageId },
        } });
    return brandProfileToDto(profile);
}
export async function updateBrandProfile(db, args) {
    const existing = await db.brandProfile.findFirst({
        where: { id: args.id, organizationId: args.organizationId, deletedAt: null },
    });
    if (!existing)
        return null;
    const input = validateBrandProfileInput(args.input);
    await assertPageInOrg(db, args.organizationId, input.facebookPageId);
    await assertProfileSlotFree(db, args.organizationId, input.facebookPageId, input.isOrgDefault, args.id);
    const profile = await db.brandProfile.update({
        where: { id: args.id },
        data: { ...input },
        include: PROFILE_INCLUDE,
    });
    await db.auditLog.create({ data: {
            organizationId: args.organizationId, userId: args.userId,
            action: "ai.brand_profile.update", status: "SUCCESS",
            details: { brandProfileId: profile.id },
        } });
    return brandProfileToDto(profile);
}
export async function deleteBrandProfile(db, args) {
    const existing = await db.brandProfile.findFirst({
        where: { id: args.id, organizationId: args.organizationId, deletedAt: null },
    });
    if (!existing)
        return null;
    await db.brandProfile.update({ where: { id: args.id }, data: { deletedAt: new Date() } });
    await db.auditLog.create({ data: {
            organizationId: args.organizationId, userId: args.userId,
            action: "ai.brand_profile.delete", status: "SUCCESS",
            details: { brandProfileId: args.id },
        } });
    return { deleted: true, id: args.id };
}
/** Resolve page + profile for generation/calendar, org-scoped. */
export async function resolveProfileAndPage(db, organizationId, facebookPageId, brandProfileId) {
    let page = null;
    let profile = null;
    if (facebookPageId)
        page = await assertPageInOrg(db, organizationId, facebookPageId);
    if (brandProfileId) {
        profile = await db.brandProfile.findFirst({
            where: { id: brandProfileId, organizationId, deletedAt: null },
            include: PROFILE_INCLUDE,
        });
        if (!profile)
            throw new ValidationError("Hồ sơ thương hiệu không thuộc tổ chức của bạn");
        if (facebookPageId && profile.facebookPageId && profile.facebookPageId !== facebookPageId) {
            throw new ValidationError("Hồ sơ thương hiệu này thuộc Fanpage khác");
        }
    }
    else if (facebookPageId) {
        profile = await db.brandProfile.findFirst({
            where: { organizationId, facebookPageId, deletedAt: null },
            include: PROFILE_INCLUDE,
        });
    }
    if (!profile) {
        profile = await db.brandProfile.findFirst({
            where: { organizationId, isOrgDefault: true, deletedAt: null },
            include: PROFILE_INCLUDE,
        });
    }
    return { profile, page };
}
function profileFacts(profile) {
    if (!profile)
        return null;
    return {
        brandName: profile.brandName,
        industry: profile.industry,
        targetCustomers: profile.targetCustomers,
        positioning: profile.positioning,
        toneOfVoice: profile.toneOfVoice,
        productInfo: profile.productInfo,
        forbiddenExpressions: profile.forbiddenExpressions,
        preferredExpressions: profile.preferredExpressions,
        contactInfo: profile.contactInfo,
        website: profile.website,
        defaultHashtags: Array.isArray(profile.defaultHashtags) ? profile.defaultHashtags : [],
        defaultCta: profile.defaultCta ?? null,
    };
}
export async function generateContent(db, config, args, deps = {}) {
    const input = validateGenerateInput(args.input);
    const { profile, page } = await resolveProfileAndPage(db, args.organizationId, input.facebookPageId, input.brandProfileId);
    const facts = profileFacts(profile);
    const prompt = buildPrompt(input, facts, page?.name ?? profile?.page?.name ?? null);
    const historyBase = {
        organizationId: args.organizationId,
        userId: args.userId,
        facebookPageId: input.facebookPageId,
        brandProfileId: profile?.id ?? null,
        provider: "openai-compatible",
        model: config.model,
        category: input.category,
        variantCount: input.variantCount,
        promptSummary: "Nhóm: " + (categoryLabelVi(input.category) ?? input.category) +
            " · Chủ đề: " + input.topic.slice(0, 200),
        input: {
            category: input.category, topic: input.topic, tone: input.tone,
            variantCount: input.variantCount, facebookPageId: input.facebookPageId,
            brandProfileId: profile?.id ?? null,
            // User-supplied facts are stored org-scoped for audit; API key never is.
            productInfoProvided: Boolean(input.productInfo),
        },
    };
    try {
        const raw = await callAiProvider(config, prompt, deps.fetchFn ?? fetch);
        const variants = parseVariants(raw, input.variantCount).map((variant) => ({
            ...variant,
            claimWarnings: checkClaims([variant.caption, variant.cta ?? "", variant.hashtags.join(" ")].join("\n"), profile?.forbiddenExpressions),
        }));
        const history = await db.aiGenerationHistory.create({
            data: { ...historyBase, status: "SUCCEEDED", output: { variants } },
        });
        await db.auditLog.create({ data: {
                organizationId: args.organizationId, userId: args.userId,
                action: "ai.generate", status: "SUCCESS",
                details: { historyId: history.id, category: input.category, variantCount: variants.length },
            } });
        return {
            variants,
            category: input.category,
            categoryLabel: categoryLabelVi(input.category),
            brandProfileId: profile?.id ?? null,
            facebookPageId: input.facebookPageId,
            model: config.model,
            historyId: history.id,
            noteVi: "Nội dung do AI tạo từ thông tin bạn cung cấp — hãy kiểm tra lại mọi dữ kiện và cảnh báo claim trước khi đăng.",
        };
    }
    catch (err) {
        if (err instanceof AiProviderError) {
            await db.aiGenerationHistory.create({
                data: { ...historyBase, status: "FAILED", errorMessage: err.message },
            }).catch(() => undefined);
            await createNotification(db, args.organizationId, "AI_GENERATION_FAILED", "Tạo nội dung AI thất bại", err.message, args.userId);
        }
        throw err;
    }
}
export async function listGenerationHistory(db, organizationId, limit = 20) {
    const rows = await db.aiGenerationHistory.findMany({
        where: { organizationId },
        orderBy: { createdAt: "desc" },
        take: Math.min(100, Math.max(1, Math.floor(limit) || 20)),
    });
    return rows.map((row) => ({
        id: row.id,
        facebookPageId: row.facebookPageId,
        brandProfileId: row.brandProfileId ?? null,
        provider: row.provider,
        model: row.model,
        category: row.category ?? null,
        categoryLabel: categoryLabelVi(row.category),
        variantCount: row.variantCount ?? null,
        promptSummary: row.promptSummary,
        status: row.status,
        errorMessage: row.errorMessage,
        createdAt: row.createdAt ? new Date(row.createdAt).toISOString() : null,
    }));
}
export { profileFacts };
