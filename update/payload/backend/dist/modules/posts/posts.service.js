// Phase 3 — content posts service. Every query is organization-scoped.
// Status is only ever DRAFT or PLANNED here; Phase 5 publishes for real.
import { categoryLabelVi, postStatusLabel, resolveTargetContent, validatePostInput, ValidationError, } from "./postValidation.js";
export function postToDto(post) {
    const mediaIds = Array.isArray(post.mediaIds) ? post.mediaIds : [];
    return {
        id: post.id,
        title: post.title,
        body: post.body,
        linkUrl: post.linkUrl,
        ctaText: post.ctaText,
        category: post.category,
        categoryLabel: categoryLabelVi(post.category),
        campaignId: post.campaignId,
        campaignName: post.campaign?.name ?? null,
        status: post.status,
        statusLabel: postStatusLabel(post.status),
        mediaIds,
        targets: (post.targets ?? []).map((t) => ({
            id: t.id,
            facebookPageId: t.facebookPageId,
            pageName: t.page?.name ?? null,
            pagePictureUrl: t.page?.pictureUrl ?? null,
            pageStatus: t.page?.status ?? null,
            publishCapable: t.page?.publishCapable ?? false,
            customBody: t.customBody,
            customLinkUrl: t.customLinkUrl,
            customCtaText: t.customCtaText,
            customMediaIds: Array.isArray(t.customMediaIds) ? t.customMediaIds : null,
            plannedScheduledAt: t.plannedScheduledAt ? new Date(t.plannedScheduledAt).toISOString() : null,
            timezone: t.timezone,
            facebookPostId: t.facebookPostId ?? null,
            facebookPostUrl: t.facebookPostId ? "https://www.facebook.com/" + t.facebookPostId : null,
            publishedAt: t.publishedAt ? new Date(t.publishedAt).toISOString() : null,
            lastError: t.lastError ?? null,
            status: t.status,
            statusLabel: postStatusLabel(t.status),
            effective: resolveTargetContent({ body: post.body, linkUrl: post.linkUrl, ctaText: post.ctaText, mediaIds }, t),
        })),
        createdAt: post.createdAt ? new Date(post.createdAt).toISOString() : null,
        updatedAt: post.updatedAt ? new Date(post.updatedAt).toISOString() : null,
    };
}
const POST_INCLUDE = {
    campaign: { select: { id: true, name: true } },
    targets: {
        include: { page: { select: { id: true, name: true, pictureUrl: true, status: true, publishCapable: true } } },
        orderBy: { createdAt: "asc" },
    },
};
async function assertReferences(db, organizationId, input) {
    const warnings = [];
    if (input.campaignId) {
        const campaign = await db.campaign.findFirst({
            where: { id: input.campaignId, organizationId, deletedAt: null },
        });
        if (!campaign)
            throw new ValidationError("Chiến dịch không thuộc tổ chức của bạn");
    }
    const allMediaIds = [...new Set([
            ...input.mediaIds,
            ...input.targets.flatMap((t) => t.customMediaIds ?? []),
        ])];
    if (allMediaIds.length) {
        const found = await db.mediaAsset.findMany({
            where: { id: { in: allMediaIds }, organizationId, deletedAt: null },
            select: { id: true },
        });
        if (found.length !== allMediaIds.length) {
            throw new ValidationError("Có hình ảnh/video không thuộc kho media của tổ chức của bạn");
        }
    }
    if (input.targets.length) {
        const pages = await db.facebookPage.findMany({
            where: {
                id: { in: input.targets.map((t) => t.facebookPageId) },
                organizationId, deletedAt: null,
            },
            select: { id: true, name: true, publishCapable: true, status: true },
        });
        if (pages.length !== input.targets.length) {
            throw new ValidationError("Có Fanpage đích không thuộc tổ chức của bạn hoặc chưa được kết nối");
        }
        for (const page of pages) {
            if (!page.publishCapable) {
                warnings.push("Fanpage \"" + page.name + "\" chưa đủ quyền đăng bài (thiếu CREATE_CONTENT hoặc pages_manage_posts). " +
                    "Bài vẫn lưu được ở dạng nháp/kế hoạch nhưng sẽ không đăng được lên Page này cho tới khi kết nối lại đủ quyền.");
            }
        }
    }
    return warnings;
}
function targetRows(input) {
    return input.targets.map((t) => ({
        facebookPageId: t.facebookPageId,
        customBody: t.customBody,
        customLinkUrl: t.customLinkUrl,
        customCtaText: t.customCtaText,
        customMediaIds: t.customMediaIds,
        plannedScheduledAt: t.plannedScheduledAt,
        timezone: t.timezone,
        status: t.plannedScheduledAt ? "PLANNED" : "DRAFT",
    }));
}
export async function createPost(db, args) {
    const input = validatePostInput(args.input);
    const warnings = await assertReferences(db, args.organizationId, input);
    const post = await db.contentPost.create({
        data: {
            organizationId: args.organizationId,
            campaignId: input.campaignId, title: input.title, body: input.body,
            linkUrl: input.linkUrl, ctaText: input.ctaText, category: input.category,
            status: input.status, mediaIds: input.mediaIds, createdById: args.userId,
            targets: { create: targetRows(input) },
        },
        include: POST_INCLUDE,
    });
    await db.auditLog.create({ data: {
            organizationId: args.organizationId, userId: args.userId,
            action: "content.create", status: "SUCCESS", details: { postId: post.id, status: post.status },
        } });
    return { post: postToDto(post), warnings };
}
export async function listPosts(db, args) {
    const page = Math.max(1, Math.floor(args.page ?? 1));
    const pageSize = Math.min(100, Math.max(1, Math.floor(args.pageSize ?? 20)));
    const where = { organizationId: args.organizationId, deletedAt: null };
    if (args.status)
        where.status = args.status;
    if (args.category)
        where.category = args.category;
    if (args.campaignId)
        where.campaignId = args.campaignId;
    if (args.search) {
        where.OR = [
            { title: { contains: args.search, mode: "insensitive" } },
            { body: { contains: args.search, mode: "insensitive" } },
        ];
    }
    const [total, rows] = await Promise.all([
        db.contentPost.count({ where }),
        db.contentPost.findMany({
            where, include: POST_INCLUDE,
            orderBy: { updatedAt: "desc" }, skip: (page - 1) * pageSize, take: pageSize,
        }),
    ]);
    return { posts: rows.map(postToDto), total, page, pageSize };
}
export async function getPost(db, organizationId, id) {
    const post = await db.contentPost.findFirst({
        where: { id, organizationId, deletedAt: null }, include: POST_INCLUDE,
    });
    return post ? postToDto(post) : null;
}
export async function updatePost(db, args) {
    const existing = await db.contentPost.findFirst({
        where: { id: args.id, organizationId: args.organizationId, deletedAt: null },
    });
    if (!existing)
        return null;
    if (existing.status !== "DRAFT" && existing.status !== "PLANNED") {
        throw new ValidationError("Bài viết ở trạng thái \"" + postStatusLabel(existing.status) + "\" không sửa được ở Phase 3");
    }
    const input = validatePostInput(args.input);
    const warnings = await assertReferences(db, args.organizationId, input);
    const post = await db.$transaction(async (tx) => {
        await tx.postPageTarget.deleteMany({ where: { postId: args.id } });
        return tx.contentPost.update({
            where: { id: args.id },
            data: {
                campaignId: input.campaignId, title: input.title, body: input.body,
                linkUrl: input.linkUrl, ctaText: input.ctaText, category: input.category,
                status: input.status, mediaIds: input.mediaIds,
                targets: { create: targetRows(input) },
            },
            include: POST_INCLUDE,
        });
    });
    await db.auditLog.create({ data: {
            organizationId: args.organizationId, userId: args.userId,
            action: "content.update", status: "SUCCESS", details: { postId: post.id, status: post.status },
        } });
    return { post: postToDto(post), warnings };
}
export async function duplicatePost(db, args) {
    const existing = await db.contentPost.findFirst({
        where: { id: args.id, organizationId: args.organizationId, deletedAt: null },
        include: { targets: true },
    });
    if (!existing)
        return null;
    // Copy is a fresh draft; planned times are cleared so a duplicate can never
    // be mistaken for a scheduled post.
    const post = await db.contentPost.create({
        data: {
            organizationId: args.organizationId,
            campaignId: existing.campaignId,
            title: (existing.title ? existing.title : "Bài viết") + " (bản sao)",
            body: existing.body, linkUrl: existing.linkUrl, ctaText: existing.ctaText,
            category: existing.category, status: "DRAFT",
            mediaIds: Array.isArray(existing.mediaIds) ? existing.mediaIds : [],
            createdById: args.userId,
            targets: { create: (existing.targets ?? []).map((t) => ({
                    facebookPageId: t.facebookPageId, customBody: t.customBody,
                    customLinkUrl: t.customLinkUrl, customCtaText: t.customCtaText,
                    customMediaIds: t.customMediaIds, plannedScheduledAt: null,
                    timezone: t.timezone, status: "DRAFT",
                })) },
        },
        include: POST_INCLUDE,
    });
    await db.auditLog.create({ data: {
            organizationId: args.organizationId, userId: args.userId,
            action: "content.duplicate", status: "SUCCESS",
            details: { postId: post.id, sourcePostId: args.id },
        } });
    return postToDto(post);
}
export async function deletePost(db, args) {
    const existing = await db.contentPost.findFirst({
        where: { id: args.id, organizationId: args.organizationId, deletedAt: null },
    });
    if (!existing)
        return null;
    if (existing.status !== "DRAFT" && existing.status !== "PLANNED") {
        throw new ValidationError("Chỉ xoá được bản nháp hoặc bài đã lên kế hoạch chưa đăng");
    }
    await db.contentPost.update({ where: { id: args.id }, data: { deletedAt: new Date() } });
    await db.auditLog.create({ data: {
            organizationId: args.organizationId, userId: args.userId,
            action: "content.delete", status: "SUCCESS", details: { postId: args.id },
        } });
    return { id: args.id, deleted: true };
}
export async function listCampaigns(db, organizationId) {
    const rows = await db.campaign.findMany({
        where: { organizationId, deletedAt: null }, orderBy: { createdAt: "desc" },
        select: { id: true, name: true, objective: true, isPaused: true },
    });
    return rows;
}
export async function createCampaign(db, args) {
    const raw = (args.input ?? {});
    const name = typeof raw.name === "string" ? raw.name.trim() : "";
    if (!name || name.length > 200)
        throw new ValidationError("Tên chiến dịch không hợp lệ");
    const objective = typeof raw.objective === "string" ? raw.objective.trim().slice(0, 500) || null : null;
    const campaign = await db.campaign.create({
        data: { organizationId: args.organizationId, name, objective },
        select: { id: true, name: true, objective: true, isPaused: true },
    });
    await db.auditLog.create({ data: {
            organizationId: args.organizationId, userId: args.userId,
            action: "campaign.create", status: "SUCCESS", details: { campaignId: campaign.id },
        } });
    return campaign;
}
