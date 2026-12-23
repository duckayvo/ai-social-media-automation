// Phase 6 — analytics service. Internal metrics come from our own DB and work
// without Meta. Engagement/impressions come ONLY from analytics_snapshots
// filled by a real Graph API sync; missing snapshot/metric = null + explicit
// Vietnamese unavailable label, never a fabricated zero. Org-scoped throughout.
import { categoryLabelVi, CONTENT_CATEGORIES } from "../posts/postValidation.js";
import { decryptToken } from "../../utils/encryption.js";
import { createNotification } from "../../utils/notify.js";
import { getMetaConfig, META_NOT_CONFIGURED_MESSAGE } from "../facebook/metaConfig.js";
import { MetaApiError } from "../facebook/metaErrors.js";
import { buildCsv, buildTimeseries, engagementTotal, groupSummaries, inRange, latestSnapshotsByPost, NO_SNAPSHOT_VI, parseDateRange, parseGranularity, summarize, UNAVAILABLE_VI, } from "./analyticsLogic.js";
import { MetaInsightsClient, PAGE_INSIGHT_METRICS, POST_INSIGHT_METRICS, } from "./metaInsights.js";
async function loadOrgData(db, organizationId) {
    const posts = await db.contentPost.findMany({
        where: { organizationId, deletedAt: null },
    });
    const postIds = posts.map((p) => p.id);
    const pages = await db.facebookPage.findMany({
        where: { organizationId, deletedAt: null },
        include: { token: true },
    });
    const campaigns = await db.campaign.findMany({
        where: { organizationId, deletedAt: null },
    });
    const targets = postIds.length
        ? await db.postPageTarget.findMany({ where: { postId: { in: postIds } } }) : [];
    const pageIds = pages.map((p) => p.id);
    const snapshots = pageIds.length
        ? await db.analyticsSnapshot.findMany({ where: { facebookPageId: { in: pageIds } } }) : [];
    const schedules = await db.publishingSchedule.findMany({ where: { organizationId } });
    const jobs = await db.publishingJob.findMany({ where: { organizationId } });
    const postById = new Map(posts.map((p) => [p.id, p]));
    const pageById = new Map(pages.map((p) => [p.id, p]));
    const campaignById = new Map(campaigns.map((c) => [c.id, c]));
    const rows = targets.map((t) => {
        const post = postById.get(t.postId);
        const page = pageById.get(t.facebookPageId);
        const campaign = post?.campaignId ? campaignById.get(post.campaignId) : null;
        return {
            status: t.status, publishedAt: t.publishedAt, updatedAt: t.updatedAt, createdAt: t.createdAt,
            pageId: t.facebookPageId, pageName: page?.name ?? "Fanpage đã xoá",
            category: post?.category ?? null, categoryLabel: categoryLabelVi(post?.category),
            campaignId: post?.campaignId ?? null, campaignName: campaign?.name ?? null,
            facebookPostId: t.facebookPostId ?? null,
        };
    });
    return { rows, targets, posts, pages, campaigns, snapshots, schedules, jobs };
}
function engagementTotals(data, rows) {
    const latest = latestSnapshotsByPost(data.snapshots);
    const published = rows.filter((r) => r.status === "PUBLISHED" && r.facebookPostId);
    const withSnapshot = published.filter((r) => latest.has(r.facebookPostId));
    const sum = (field) => {
        const values = withSnapshot
            .map((r) => latest.get(r.facebookPostId)?.[field])
            .filter((v) => typeof v === "number");
        return values.length ? values.reduce((a, b) => a + b, 0) : null;
    };
    const totals = {
        reactions: sum("reactions"), comments: sum("comments"), shares: sum("shares"),
        impressions: sum("impressions"), reach: sum("reach"), engagedUsers: sum("engagedUsers"),
    };
    const anyData = Object.values(totals).some((v) => v !== null);
    return {
        ...totals,
        postsWithData: withSnapshot.length,
        postsPublished: published.length,
        status: anyData ? "available" : "unavailable",
        messageVi: anyData
            ? "Số liệu tương tác từ lần đồng bộ Meta gần nhất (" + withSnapshot.length + "/" +
                published.length + " bài đã đăng có số liệu)."
            : published.length
                ? NO_SNAPSHOT_VI + ". Hãy bấm Đồng bộ số liệu từ Meta."
                : "Chưa có bài nào đăng thành công trong khoảng ngày này nên chưa có số liệu tương tác.",
    };
}
export async function getOverview(db, organizationId, query) {
    const range = parseDateRange(query);
    const data = await loadOrgData(db, organizationId);
    const rows = data.rows.filter((r) => inRange(r, range));
    const summary = summarize(rows);
    const pendingSchedules = data.schedules.filter((s) => s.status === "PENDING" && !s.isPaused).length;
    const failedJobs = data.jobs.filter((j) => j.status === "FAILED").length;
    return {
        range: { from: range.from.toISOString(), to: range.to.toISOString() },
        ...summary,
        scheduledPending: pendingSchedules,
        failedJobs,
        engagement: engagementTotals(data, rows),
        noteVi: "Số bài/tỉ lệ tính từ cơ sở dữ liệu của hệ thống. Tương tác/lượt xem chỉ hiện khi đã đồng bộ thật từ Meta.",
    };
}
export async function getPageComparison(db, organizationId, query) {
    const range = parseDateRange(query);
    const data = await loadOrgData(db, organizationId);
    const rows = data.rows.filter((r) => inRange(r, range));
    const latest = latestSnapshotsByPost(data.snapshots);
    return data.pages.map((page) => {
        const pageRows = rows.filter((r) => r.pageId === page.id);
        const published = pageRows.filter((r) => r.status === "PUBLISHED" && r.facebookPostId);
        const withData = published.filter((r) => latest.has(r.facebookPostId));
        const sumField = (f) => {
            const vs = withData.map((r) => latest.get(r.facebookPostId)?.[f])
                .filter((v) => typeof v === "number");
            return vs.length ? vs.reduce((a, b) => a + b, 0) : null;
        };
        const hasInsightsPermission = Array.isArray(page.permissions)
            ? page.permissions.includes("read_insights") : null;
        return {
            pageId: page.id, metaPageId: page.pageId, name: page.name, pictureUrl: page.pictureUrl,
            connectionStatus: page.status,
            ...summarize(pageRows),
            reactions: sumField("reactions"), comments: sumField("comments"), shares: sumField("shares"),
            impressions: sumField("impressions"), reach: sumField("reach"),
            postsWithData: withData.length,
            insightsStatus: withData.length ? "available" : "unavailable",
            insightsMessageVi: withData.length ? null
                : !page.token?.ciphertext || page.token?.revokedAt
                    ? UNAVAILABLE_VI + " (Fanpage chưa kết nối token)"
                    : hasInsightsPermission === false
                        ? UNAVAILABLE_VI + " (chưa cấp quyền read_insights — kết nối lại Fanpage sau khi bật META_INCLUDE_READ_INSIGHTS)"
                        : NO_SNAPSHOT_VI,
        };
    }).sort((a, b) => b.published - a.published);
}
export async function getCategoryComparison(db, organizationId, query) {
    const range = parseDateRange(query);
    const data = await loadOrgData(db, organizationId);
    const rows = data.rows.filter((r) => inRange(r, range));
    const grouped = groupSummaries(rows, (r) => ({
        key: r.category ?? "uncategorized", label: r.categoryLabel ?? "Chưa phân nhóm",
    }));
    const byKey = new Map(grouped.map((g) => [g.key, g]));
    // All 12 categories always listed; zero here is a real DB count.
    const all = CONTENT_CATEGORIES.map((c) => byKey.get(c.key) ?? { key: c.key, label: c.labelVi, ...summarize([]) });
    const extra = grouped.filter((g) => !CONTENT_CATEGORIES.some((c) => c.key === g.key));
    return [...all, ...extra].sort((a, b) => b.published - a.published || b.total - a.total);
}
export async function getCampaignComparison(db, organizationId, query) {
    const range = parseDateRange(query);
    const data = await loadOrgData(db, organizationId);
    const rows = data.rows.filter((r) => inRange(r, range));
    return groupSummaries(rows, (r) => ({
        key: r.campaignId ?? "none", label: r.campaignName ?? "Không thuộc chiến dịch",
    }));
}
export async function getTimeseries(db, organizationId, query) {
    const range = parseDateRange(query);
    const granularity = parseGranularity(query.granularity);
    const data = await loadOrgData(db, organizationId);
    const rows = data.rows.filter((r) => inRange(r, range));
    return {
        granularity, timezone: "Asia/Ho_Chi_Minh",
        range: { from: range.from.toISOString(), to: range.to.toISOString() },
        buckets: buildTimeseries(rows, granularity, range),
    };
}
export async function getTopPosts(db, organizationId, query) {
    const range = parseDateRange(query);
    const data = await loadOrgData(db, organizationId);
    const latest = latestSnapshotsByPost(data.snapshots);
    const postById = new Map(data.posts.map((p) => [p.id, p]));
    const limit = Math.min(100, Math.max(1, Math.floor(query.limit ?? 20) || 20));
    return data.targets
        .filter((t) => t.status === "PUBLISHED" && t.facebookPostId)
        .map((t) => {
        const post = postById.get(t.postId);
        const page = data.pages.find((p) => p.id === t.facebookPageId);
        const snap = latest.get(t.facebookPostId) ?? null;
        const row = {
            status: t.status, publishedAt: t.publishedAt, updatedAt: t.updatedAt, createdAt: t.createdAt,
            pageId: t.facebookPageId, pageName: page?.name ?? "", category: post?.category ?? null,
            categoryLabel: categoryLabelVi(post?.category), campaignId: post?.campaignId ?? null,
            campaignName: null, facebookPostId: t.facebookPostId,
        };
        return { t, post, page, snap, inRange: inRange(row, range) };
    })
        .filter((x) => x.inRange)
        .map(({ t, post, page, snap }) => ({
        targetId: t.id, facebookPostId: t.facebookPostId,
        facebookPostUrl: "https://www.facebook.com/" + t.facebookPostId,
        title: post?.title ?? null,
        bodyPreview: String(t.customBody ?? post?.body ?? "").slice(0, 160),
        pageName: page?.name ?? "Fanpage đã xoá",
        categoryLabel: categoryLabelVi(post?.category),
        publishedAt: t.publishedAt ? new Date(t.publishedAt).toISOString() : null,
        reactions: snap?.reactions ?? null, comments: snap?.comments ?? null,
        shares: snap?.shares ?? null, impressions: snap?.impressions ?? null,
        reach: snap?.reach ?? null, engagedUsers: snap?.engagedUsers ?? null,
        engagement: engagementTotal(snap),
        metricsStatus: snap ? "available" : "unavailable",
        metricsMessageVi: snap ? null : NO_SNAPSHOT_VI,
        fetchedAt: snap?.fetchedAt ? new Date(snap.fetchedAt).toISOString() : null,
    }))
        .sort((a, b) => (b.engagement ?? -1) - (a.engagement ?? -1))
        .slice(0, limit);
}
export async function exportAnalyticsCsv(db, organizationId, query) {
    const range = parseDateRange(query);
    const pages = await getPageComparison(db, organizationId, query);
    const categories = await getCategoryComparison(db, organizationId, query);
    const rows = [];
    rows.push(["Báo cáo hiệu quả", range.from.toISOString(), range.to.toISOString()]);
    rows.push(["--- Theo Fanpage ---"]);
    for (const p of pages) {
        rows.push([p.name, p.published, p.failed, p.pending + p.planned, p.successRate,
            p.reactions, p.comments, p.shares, p.impressions, p.reach]);
    }
    rows.push(["--- Theo nhóm nội dung ---"]);
    for (const c of categories) {
        rows.push([c.label, c.published, c.failed, c.pending + c.planned, c.successRate,
            null, null, null, null, null]);
    }
    return buildCsv(["Mục", "Đã đăng", "Thất bại", "Đang chờ/đã lên kế hoạch", "Tỉ lệ thành công (%)",
        "Cảm xúc", "Bình luận", "Chia sẻ", "Lượt hiển thị", "Tiếp cận"], rows);
}
function encryptionKeyFromEnv() {
    const raw = (process.env.TOKEN_ENCRYPTION_KEY ?? "").trim();
    const key = Buffer.from(raw, "base64");
    if (key.length !== 32)
        throw new Error("TOKEN_ENCRYPTION_KEY chưa cấu hình đúng 32 byte base64");
    return key;
}
export const defaultSyncDeps = {
    client: () => {
        const config = getMetaConfig();
        return config ? new MetaInsightsClient(config.graphApiVersion) : null;
    },
    encryptionKey: encryptionKeyFromEnv,
    now: () => new Date(),
};
async function upsertSnapshot(db, data) {
    const existing = await db.analyticsSnapshot.findFirst({
        where: {
            facebookPageId: data.facebookPageId, facebookPostId: data.facebookPostId,
            periodStart: data.periodStart, periodEnd: data.periodEnd,
        },
    });
    if (existing)
        return db.analyticsSnapshot.update({ where: { id: existing.id }, data });
    return db.analyticsSnapshot.create({ data });
}
export async function syncInsights(db, args, deps = defaultSyncDeps) {
    const client = deps.client();
    if (!client) {
        return {
            status: "not_configured", syncedPosts: 0, syncedPages: 0, unavailable: [],
            messageVi: META_NOT_CONFIGURED_MESSAGE,
        };
    }
    const data = await loadOrgData(db, args.organizationId);
    const published = data.targets.filter((t) => t.status === "PUBLISHED" && t.facebookPostId);
    const now = deps.now();
    const periodStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
    const periodEnd = new Date(periodStart.getTime() + 24 * 3600 * 1000 - 1);
    const unavailable = [];
    let syncedPosts = 0;
    let syncedPages = 0;
    const pageTokenCache = new Map();
    const tokenFor = (page) => {
        if (pageTokenCache.has(page.id))
            return pageTokenCache.get(page.id);
        let token = null;
        if (page.token?.ciphertext && !page.token.revokedAt) {
            try {
                token = decryptToken(page.token.ciphertext, deps.encryptionKey());
            }
            catch {
                token = null;
            }
        }
        pageTokenCache.set(page.id, token);
        return token;
    };
    for (const target of published) {
        const page = data.pages.find((p) => p.id === target.facebookPageId);
        if (!page)
            continue;
        const token = tokenFor(page);
        if (!token) {
            unavailable.push({ pageName: page.name, facebookPostId: target.facebookPostId,
                reasonVi: UNAVAILABLE_VI + " (Fanpage chưa có token hoặc token đã thu hồi)" });
            continue;
        }
        try {
            const engagement = await client.fetchPostEngagement(target.facebookPostId, token);
            const hasReadInsights = Array.isArray(page.permissions)
                ? page.permissions.includes("read_insights") : null;
            const metricValues = {};
            const metricUnavailable = {};
            for (const metric of POST_INSIGHT_METRICS) {
                if (hasReadInsights === false) {
                    metricValues[metric] = null;
                    metricUnavailable[metric] =
                        "Chưa cấp quyền read_insights. Bật META_INCLUDE_READ_INSIGHTS=true rồi kết nối lại Fanpage.";
                    continue;
                }
                const result = await client.fetchPostInsightMetric(target.facebookPostId, token, metric);
                metricValues[metric] = result.value;
                if (result.unavailableReasonVi)
                    metricUnavailable[metric] = result.unavailableReasonVi;
            }
            await upsertSnapshot(db, {
                organizationId: args.organizationId,
                facebookPageId: page.id, facebookPostId: target.facebookPostId,
                periodStart, periodEnd, fetchedAt: now,
                reactions: engagement.reactions, comments: engagement.comments, shares: engagement.shares,
                impressions: metricValues.post_impressions ?? null,
                reach: metricValues.post_impressions_unique ?? null,
                engagedUsers: metricValues.post_engaged_users ?? null,
                raw: { source: "meta_graph_api", fetchedAt: now.toISOString(), metricUnavailable },
            });
            syncedPosts += 1;
        }
        catch (err) {
            if (err instanceof MetaApiError && err.code === 190) {
                await db.facebookPage.update({ where: { id: page.id },
                    data: { status: "TOKEN_EXPIRED", publishCapable: false, lastCheckedAt: now } }).catch(() => undefined);
                await createNotification(db, args.organizationId, "TOKEN_EXPIRED", "Token Fanpage đã hết hạn", "Fanpage \"" + page.name + "\" cần kết nối lại để đồng bộ số liệu và đăng bài.");
                unavailable.push({ pageName: page.name, facebookPostId: target.facebookPostId, reasonVi: err.messageVi });
            }
            else if (err instanceof MetaApiError && (err.code === 200 || err.code === 10)) {
                await createNotification(db, args.organizationId, "PERMISSION_LOST", "Fanpage thiếu quyền truy cập", "Fanpage \"" + page.name + "\": " + err.messageVi);
                unavailable.push({ pageName: page.name, facebookPostId: target.facebookPostId, reasonVi: err.messageVi });
            }
            else {
                unavailable.push({ pageName: page.name, facebookPostId: target.facebookPostId,
                    reasonVi: err instanceof MetaApiError ? err.messageVi : "Đồng bộ số liệu thất bại do lỗi hệ thống" });
            }
        }
    }
    // Page-level insights (only where read_insights was granted).
    for (const page of data.pages) {
        const token = tokenFor(page);
        const hasReadInsights = Array.isArray(page.permissions) && page.permissions.includes("read_insights");
        if (!token || !hasReadInsights)
            continue;
        try {
            const values = {};
            const metricUnavailable = {};
            for (const metric of PAGE_INSIGHT_METRICS) {
                const result = await client.fetchPageInsightMetric(page.pageId, token, metric);
                values[metric] = result.value;
                if (result.unavailableReasonVi)
                    metricUnavailable[metric] = result.unavailableReasonVi;
            }
            await upsertSnapshot(db, {
                organizationId: args.organizationId,
                facebookPageId: page.id, facebookPostId: null,
                periodStart, periodEnd, fetchedAt: now,
                impressions: values.page_impressions ?? null,
                engagedUsers: values.page_post_engagements ?? null,
                raw: { source: "meta_graph_api_page_insights", fetchedAt: now.toISOString(), metricUnavailable },
            });
            syncedPages += 1;
        }
        catch { /* per-page failure already surfaced via post sync/unavailable */ }
    }
    await db.auditLog.create({ data: {
            organizationId: args.organizationId, userId: args.userId,
            action: "analytics.sync", status: unavailable.length && !syncedPosts ? "FAILED" : "SUCCESS",
            details: { syncedPosts, syncedPages, unavailableCount: unavailable.length },
        } }).catch(() => undefined);
    return {
        status: syncedPosts || syncedPages ? "synced" : "unavailable",
        syncedPosts, syncedPages, unavailable,
        messageVi: published.length === 0
            ? "Chưa có bài nào đăng thành công nên chưa có số liệu để đồng bộ từ Meta."
            : "Đã đồng bộ số liệu cho " + syncedPosts + "/" + published.length +
                " bài đã đăng" + (unavailable.length ? "; " + unavailable.length + " bài chưa có số liệu (xem lý do bên dưới)." : "."),
    };
}
/** Worker entry: sync every organization (repeatable BullMQ job). */
export async function syncAllOrganizations(db, deps = defaultSyncDeps) {
    if (!deps.client())
        return { status: "not_configured", organizations: 0 };
    const orgs = await db.organization.findMany({ where: { deletedAt: null } });
    let syncedPosts = 0;
    for (const org of orgs) {
        const result = await syncInsights(db, { organizationId: org.id, userId: null }, deps);
        syncedPosts += result.syncedPosts;
    }
    return { status: "synced", organizations: orgs.length, syncedPosts };
}
