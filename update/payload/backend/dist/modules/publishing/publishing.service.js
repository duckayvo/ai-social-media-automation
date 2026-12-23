// Phase 5 — scheduling + publishing engine service.
// PostgreSQL rows (publishing_schedules / publishing_jobs) are the source of
// truth; BullMQ only triggers execution. A target becomes PUBLISHED only with
// a valid ID returned by Meta. Ambiguous outcomes are FAILED with an honest
// "unknown" note and are never auto-reposted.
import { createHash } from "node:crypto";
import { getMetaConfig, META_NOT_CONFIGURED_MESSAGE } from "../facebook/metaConfig.js";
import { MetaApiError } from "../facebook/metaErrors.js";
import { postStatusLabel, resolveTargetContent, ValidationError } from "../posts/postValidation.js";
import { decryptToken, loadEncryptionKey } from "../../utils/encryption.js";
import { backoffDelayMs } from "../../utils/scheduler.js";
import { getObject, storageConfigFromEnv } from "../media/mediaStorage.js";
import { getQueueAdapter } from "../../queues/publishingQueue.js";
import { AmbiguousPublishError, MetaPublisher } from "./metaPublisher.js";
import { AMBIGUOUS_MESSAGE_VI, classifyMetaError, expandRecurrence, maxPublishAttempts, parseScheduleInstant, scheduleDelayMs, validatePublishContent, validateRecurrence, } from "./publishLogic.js";
export const defaultDeps = {
    publisher: () => {
        const config = getMetaConfig();
        return config ? new MetaPublisher(config) : null;
    },
    queue: getQueueAdapter(),
    loadMediaBytes: (asset) => getObject(storageConfigFromEnv(), asset.storageKey),
    encryptionKey: () => loadEncryptionKey(process.env.TOKEN_ENCRYPTION_KEY),
};
export class RetryablePublishError extends Error {
    retryable = true;
    constructor(message) { super(message); this.name = "RetryablePublishError"; }
}
function jobIdempotencyKey(postId, targetId, scheduledAt) {
    return createHash("sha256").update(postId + "|" + targetId + "|" + scheduledAt.toISOString()).digest("hex");
}
function err503(message) {
    const err = new ValidationError(message);
    err.status = 503;
    return err;
}
export function scheduleToDto(s) {
    return {
        id: s.id, postId: s.postId, targetId: s.postPageTargetId, campaignId: s.campaignId,
        facebookPageId: s.facebookPageId,
        pageName: s.page?.name ?? null, pagePictureUrl: s.page?.pictureUrl ?? null,
        postTitle: s.post?.title ?? null,
        postBody: s.post?.body ? String(s.post.body).slice(0, 200) : null,
        scheduledAt: s.scheduledAt ? new Date(s.scheduledAt).toISOString() : null,
        timezone: s.timezone, recurrenceRule: s.recurrenceRule,
        status: s.status, isPaused: s.isPaused,
        targetStatus: s.target?.status ?? null,
        targetStatusLabel: s.target ? postStatusLabel(s.target.status) : null,
        facebookPostId: s.target?.facebookPostId ?? null,
        facebookPostUrl: s.target?.facebookPostId ? "https://www.facebook.com/" + s.target.facebookPostId : null,
        lastError: s.target?.lastError ?? null,
        job: Array.isArray(s.jobs) && s.jobs[0] ? jobToDto(s.jobs[0]) : null,
        createdAt: s.createdAt ? new Date(s.createdAt).toISOString() : null,
    };
}
export function jobToDto(j) {
    return {
        id: j.id, scheduleId: j.scheduleId, postId: j.postId, targetId: j.postPageTargetId,
        facebookPageId: j.facebookPageId, pageName: j.page?.name ?? null,
        postTitle: j.post?.title ?? null,
        scheduledAt: j.scheduledAt ? new Date(j.scheduledAt).toISOString() : null,
        timezone: j.timezone, status: j.status, retryCount: j.retryCount,
        maxAttempts: j.maxAttempts, lastError: j.lastError,
        facebookPostId: j.facebookPostId,
        facebookPostUrl: j.facebookPostId ? "https://www.facebook.com/" + j.facebookPostId : null,
        startedAt: j.startedAt ? new Date(j.startedAt).toISOString() : null,
        finishedAt: j.finishedAt ? new Date(j.finishedAt).toISOString() : null,
    };
}
const TARGET_INCLUDE = {
    post: true,
    page: { include: { token: true } },
};
async function loadTarget(db, organizationId, targetId) {
    const target = await db.postPageTarget.findFirst({
        where: { id: targetId }, include: TARGET_INCLUDE,
    });
    if (!target || target.post?.organizationId !== organizationId || target.post?.deletedAt)
        return null;
    return target;
}
async function loadPostTargets(db, organizationId, postId, targetIds) {
    const post = await db.contentPost.findFirst({
        where: { id: postId, organizationId, deletedAt: null },
        include: { targets: { include: { page: { include: { token: true } } }, orderBy: { createdAt: "asc" } } },
    });
    if (!post)
        return null;
    if (targetIds?.length) {
        const wanted = new Set(targetIds);
        post.targets = post.targets.filter((t) => wanted.has(t.id));
        if (post.targets.length !== wanted.size) {
            throw new ValidationError("Có Fanpage đích không thuộc bài viết này");
        }
    }
    return post;
}
async function writeLog(db, job, level, message, code, subcode) {
    await db.publishingLog.create({ data: {
            organizationId: job.organizationId, jobId: job.id, level, message,
            metaErrorCode: code ?? null, metaErrorSubcode: subcode ?? null,
        } }).catch(() => undefined);
}
async function audit(db, organizationId, userId, action, status, details) {
    await db.auditLog.create({ data: { organizationId, userId, action, status, details } }).catch(() => undefined);
}
async function notify(db, organizationId, type, titleVi, bodyVi) {
    await db.notification.create({ data: { organizationId, type, titleVi, bodyVi } }).catch(() => undefined);
}
async function refreshPostStatus(db, postId) {
    const targets = await db.postPageTarget.findMany({ where: { postId }, select: { status: true } });
    if (!targets.length)
        return;
    const statuses = targets.map((t) => t.status);
    let status = "DRAFT";
    if (statuses.every((s) => s === "PUBLISHED"))
        status = "PUBLISHED";
    else if (statuses.some((s) => s === "PROCESSING"))
        status = "PROCESSING";
    else if (statuses.some((s) => s === "PENDING_PUBLISH"))
        status = "PENDING_PUBLISH";
    else if (statuses.some((s) => s === "NEEDS_REAUTH"))
        status = "NEEDS_REAUTH";
    else if (statuses.some((s) => s === "FAILED"))
        status = "FAILED";
    else if (statuses.every((s) => s === "CANCELLED"))
        status = "CANCELLED";
    else if (statuses.some((s) => s === "PLANNED"))
        status = "PLANNED";
    await db.contentPost.update({ where: { id: postId }, data: { status } }).catch(() => undefined);
}
/** Pre-publish validation. Throws ValidationError with Vietnamese message;
 *  callers decide whether status stays unchanged (publish-now) or fails (job). */
async function preparePublish(db, organizationId, target, deps) {
    const publisher = deps.publisher();
    if (!publisher)
        throw err503(META_NOT_CONFIGURED_MESSAGE);
    const page = target.page;
    if (!page || page.deletedAt)
        throw new ValidationError("Fanpage đích không còn tồn tại");
    if (page.status !== "CONNECTED" || !page.publishCapable) {
        throw new ValidationError("Fanpage \"" + page.name + "\" chưa đủ điều kiện đăng bài (trạng thái hiện tại chưa kết nối đủ quyền CREATE_CONTENT/pages_manage_posts). Hãy kết nối lại Fanpage.");
    }
    if (!page.token?.ciphertext || page.token.revokedAt) {
        throw new ValidationError("Fanpage \"" + page.name + "\" chưa có token đăng bài. Hãy kết nối lại Fanpage.");
    }
    let pageToken;
    try {
        pageToken = decryptToken(page.token.ciphertext, deps.encryptionKey());
    }
    catch {
        throw err503("Không giải mã được token Fanpage. Kiểm tra TOKEN_ENCRYPTION_KEY trên máy chủ.");
    }
    const post = target.post;
    const effective = resolveTargetContent({ body: post.body, linkUrl: post.linkUrl, ctaText: post.ctaText, mediaIds: Array.isArray(post.mediaIds) ? post.mediaIds : [] }, target);
    let assets = [];
    if (effective.mediaIds.length) {
        const found = await db.mediaAsset.findMany({
            where: { id: { in: effective.mediaIds }, organizationId, deletedAt: null },
        });
        const byId = new Map(found.map((a) => [a.id, a]));
        if (found.length !== effective.mediaIds.length) {
            throw new ValidationError("Có hình ảnh/video của bài viết không còn trong kho media");
        }
        assets = effective.mediaIds.map((id) => byId.get(id));
    }
    const kind = validatePublishContent({ body: effective.body, linkUrl: effective.linkUrl, media: assets });
    return { publisher, page, pageToken, effective, assets, kind };
}
async function loadFiles(assets, deps) {
    const files = [];
    for (const asset of assets) {
        let body;
        try {
            body = await deps.loadMediaBytes(asset);
        }
        catch {
            throw new ValidationError("Không đọc được tệp media \"" + asset.fileName + "\" từ kho lưu trữ");
        }
        files.push({ fileName: asset.fileName, mimeType: asset.mimeType, body });
    }
    return files;
}
/** Publish one target now. `job` row must already exist (publish-now creates
 *  one; the worker passes its scheduled job). */
export async function publishTarget(db, args, deps = defaultDeps) {
    const target = await loadTarget(db, args.organizationId, args.targetId);
    if (!target)
        throw new ValidationError("Không tìm thấy Fanpage đích của bài viết");
    const pageName = target.page?.name ?? "Fanpage";
    if (target.facebookPostId && target.status === "PUBLISHED") {
        // Idempotent: already published with a real Meta ID — never post again.
        await db.publishingJob.update({ where: { id: args.job.id }, data: {
                status: "SUCCEEDED", facebookPostId: target.facebookPostId, finishedAt: new Date(), lastError: null,
            } }).catch(() => undefined);
        return { targetId: target.id, pageName, status: "PUBLISHED", statusLabel: postStatusLabel("PUBLISHED"),
            facebookPostId: target.facebookPostId, facebookPostUrl: "https://www.facebook.com/" + target.facebookPostId, error: null };
    }
    const prepared = await preparePublish(db, args.organizationId, target, deps);
    // Atomic claim: only one publisher may move the target to PROCESSING.
    const claim = await db.postPageTarget.updateMany({
        where: { id: target.id, facebookPostId: null,
            status: { in: ["DRAFT", "PLANNED", "PENDING_PUBLISH", "FAILED", "NEEDS_REAUTH"] } },
        data: { status: "PROCESSING", lastError: null, lastErrorCode: null },
    });
    if (!claim || claim.count === 0) {
        throw new ValidationError("Bài viết đang được xử lý đăng hoặc đã đăng rồi — không đăng trùng.");
    }
    await db.publishingJob.update({ where: { id: args.job.id }, data: {
            status: "PROCESSING", startedAt: new Date(),
        } }).catch(() => undefined);
    await refreshPostStatus(db, target.postId);
    try {
        const files = await loadFiles(prepared.assets, deps);
        const input = { body: prepared.effective.body, linkUrl: prepared.effective.linkUrl, ctaText: prepared.effective.ctaText };
        let facebookPostId;
        if (prepared.kind === "feed")
            facebookPostId = await prepared.publisher.publishFeed(prepared.page.pageId, prepared.pageToken, input);
        else if (prepared.kind === "photo")
            facebookPostId = await prepared.publisher.publishPhoto(prepared.page.pageId, prepared.pageToken, { ...input, file: files[0] });
        else if (prepared.kind === "album")
            facebookPostId = await prepared.publisher.publishAlbum(prepared.page.pageId, prepared.pageToken, { ...input, files });
        else
            facebookPostId = await prepared.publisher.publishVideo(prepared.page.pageId, prepared.pageToken, { ...input, file: files[0] });
        const now = new Date();
        await db.postPageTarget.update({ where: { id: target.id }, data: {
                status: "PUBLISHED", facebookPostId, publishedAt: now, lastError: null, lastErrorCode: null,
            } });
        await db.publishingJob.update({ where: { id: args.job.id }, data: {
                status: "SUCCEEDED", facebookPostId, finishedAt: now, lastError: null,
            } }).catch(() => undefined);
        if (args.job.scheduleId) {
            await db.publishingSchedule.update({ where: { id: args.job.scheduleId }, data: { status: "COMPLETED" } }).catch(() => undefined);
        }
        await writeLog(db, args.job, "INFO", "Đã đăng thành công lên Fanpage \"" + pageName + "\" (ID bài viết: " + facebookPostId + ").");
        await notify(db, args.organizationId, "POST_PUBLISHED", "Đã đăng bài thành công", "Bài viết đã đăng lên Fanpage \"" + pageName + "\" (ID: " + facebookPostId + ").");
        await audit(db, args.organizationId, args.userId, "publishing.publish", "SUCCESS", { postId: target.postId, targetId: target.id, facebookPostId });
        await refreshPostStatus(db, target.postId);
        return { targetId: target.id, pageName, status: "PUBLISHED", statusLabel: postStatusLabel("PUBLISHED"),
            facebookPostId, facebookPostUrl: "https://www.facebook.com/" + facebookPostId, error: null };
    }
    catch (err) {
        const ambiguous = err instanceof AmbiguousPublishError;
        const metaErr = err instanceof MetaApiError ? err : null;
        const classified = ambiguous
            ? { targetStatus: "FAILED", retryable: false, messageVi: AMBIGUOUS_MESSAGE_VI }
            : metaErr
                ? classifyMetaError(metaErr.code, metaErr.message)
                : { targetStatus: "FAILED", retryable: false,
                    messageVi: err instanceof ValidationError ? err.message : "Đăng bài thất bại do lỗi hệ thống." };
        const errorCode = ambiguous ? -1 : metaErr?.code ?? null;
        const attemptsUsed = (args.job.retryCount ?? 0) + 1;
        const willRetry = Boolean(args.allowAutoRetry && classified.retryable && attemptsUsed < (args.job.maxAttempts ?? maxPublishAttempts()));
        await db.postPageTarget.update({ where: { id: target.id }, data: {
                status: willRetry ? "PENDING_PUBLISH" : classified.targetStatus,
                lastError: classified.messageVi, lastErrorCode: errorCode,
            } }).catch(() => undefined);
        await db.publishingJob.update({ where: { id: args.job.id }, data: {
                status: willRetry ? "QUEUED" : "FAILED",
                retryCount: attemptsUsed, lastError: classified.messageVi,
                finishedAt: willRetry ? null : new Date(),
            } }).catch(() => undefined);
        if (classified.targetStatus === "NEEDS_REAUTH") {
            await db.facebookPage.update({ where: { id: prepared.page.id }, data: {
                    status: "TOKEN_EXPIRED", publishCapable: false, lastCheckedAt: new Date(),
                } }).catch(() => undefined);
            await notify(db, args.organizationId, "TOKEN_EXPIRED", "Token Fanpage đã hết hạn", "Fanpage \"" + pageName + "\" cần kết nối lại trước khi đăng bài.");
        }
        if (metaErr && (metaErr.code === 200 || metaErr.code === 10)) {
            await notify(db, args.organizationId, "PERMISSION_LOST", "Fanpage thiếu quyền truy cập", "Fanpage \"" + pageName + "\": " + classified.messageVi);
        }
        await writeLog(db, args.job, "ERROR", classified.messageVi, errorCode, metaErr?.subcode ?? null);
        await notify(db, args.organizationId, "POST_FAILED", "Đăng bài thất bại", "Fanpage \"" + pageName + "\": " + classified.messageVi);
        await audit(db, args.organizationId, args.userId, "publishing.publish", "FAILED", { postId: target.postId, targetId: target.id, metaErrorCode: errorCode, ambiguous });
        await refreshPostStatus(db, target.postId);
        if (willRetry)
            throw new RetryablePublishError(classified.messageVi);
        return { targetId: target.id, pageName,
            status: classified.targetStatus, statusLabel: postStatusLabel(classified.targetStatus),
            facebookPostId: null, facebookPostUrl: null, error: classified.messageVi };
    }
}
/** POST /api/posts/:id/publish-now — validates every target first so a
 *  misconfigured Page blocks the batch before anything is posted. */
export async function publishNow(db, args, deps = defaultDeps) {
    const post = await loadPostTargets(db, args.organizationId, args.postId, args.targetIds);
    if (!post)
        return null;
    if (!post.targets.length)
        throw new ValidationError("Bài viết chưa chọn Fanpage đích nào để đăng");
    for (const target of post.targets) {
        if (target.status === "PUBLISHED" && target.facebookPostId)
            continue;
        if (target.status === "PROCESSING")
            throw new ValidationError("Bài viết đang được xử lý đăng, vui lòng chờ");
        await preparePublish(db, args.organizationId, { ...target, post }, deps); // status unchanged on error
    }
    const results = [];
    for (const target of post.targets) {
        const now = new Date();
        const job = await db.publishingJob.create({ data: {
                organizationId: args.organizationId, campaignId: post.campaignId,
                postId: post.id, postPageTargetId: target.id, facebookPageId: target.facebookPageId,
                idempotencyKey: jobIdempotencyKey(post.id, target.id, now) + ":now:" + now.getTime(),
                scheduledAt: now, timezone: target.timezone ?? "Asia/Ho_Chi_Minh",
                status: "QUEUED", maxAttempts: maxPublishAttempts(),
            } });
        results.push(await publishTarget(db, {
            organizationId: args.organizationId, userId: args.userId, targetId: target.id, job,
        }, deps));
    }
    return { results };
}
async function enqueueJob(db, job, schedule, deps) {
    const data = {
        jobId: job.id, scheduleId: schedule?.id ?? job.scheduleId ?? null,
        postId: job.postId, targetId: job.postPageTargetId, pageId: job.facebookPageId,
        organizationId: job.organizationId,
        scheduledAt: new Date(job.scheduledAt).toISOString(),
        timezone: job.timezone, idempotencyKey: job.idempotencyKey,
    };
    try {
        await deps.queue.enqueue(data, scheduleDelayMs(new Date(job.scheduledAt)));
        return null;
    }
    catch {
        return "Lịch đã lưu trong cơ sở dữ liệu nhưng chưa nạp được vào hàng đợi Redis; worker sẽ nạp lại khi khởi động.";
    }
}
async function clonePostForOccurrence(db, post, target, userId, when) {
    const clone = await db.contentPost.create({
        data: {
            organizationId: post.organizationId, campaignId: post.campaignId,
            title: (post.title ? post.title : "Bài viết") + " (lặp " + when.toISOString().slice(0, 10) + ")",
            body: post.body, linkUrl: post.linkUrl, ctaText: post.ctaText, category: post.category,
            status: "PENDING_PUBLISH", mediaIds: Array.isArray(post.mediaIds) ? post.mediaIds : [],
            createdById: userId,
            targets: { create: [{
                        facebookPageId: target.facebookPageId, customBody: target.customBody,
                        customLinkUrl: target.customLinkUrl, customCtaText: target.customCtaText,
                        customMediaIds: target.customMediaIds, plannedScheduledAt: when,
                        timezone: target.timezone, status: "PENDING_PUBLISH",
                    }] },
        },
        include: { targets: true },
    });
    return { post: clone, target: clone.targets[0] };
}
/** POST /api/posts/:id/schedule — one schedule+job per target per occurrence.
 *  Recurring occurrences after the first get their own cloned post/target so
 *  each publish has its own status and Facebook post ID. */
export async function schedulePost(db, args, deps = defaultDeps) {
    const raw = (args.input ?? {});
    const { utc, timezone } = parseScheduleInstant(raw);
    const recurrence = validateRecurrence(raw.recurrence);
    const targetIds = Array.isArray(raw.targetIds) ? raw.targetIds.filter((t) => typeof t === "string") : undefined;
    const post = await loadPostTargets(db, args.organizationId, args.postId, targetIds);
    if (!post)
        return null;
    if (!post.targets.length)
        throw new ValidationError("Bài viết chưa chọn Fanpage đích nào để lên lịch");
    const warnings = [];
    for (const target of post.targets) {
        if (target.status === "PUBLISHED") {
            throw new ValidationError("Bài viết đã đăng lên Fanpage \"" + (target.page?.name ?? "") + "\" rồi, không lên lịch lại được. Hãy nhân bản bài viết.");
        }
        const active = await db.publishingSchedule.findFirst({
            where: { postPageTargetId: target.id, status: { in: ["PENDING", "PAUSED"] } },
        });
        if (active)
            throw new ValidationError("Fanpage \"" + (target.page?.name ?? "") + "\" đã có lịch đăng đang chờ cho bài này. Hãy huỷ hoặc đổi giờ lịch cũ trước.");
        if (!target.page?.publishCapable) {
            warnings.push("Fanpage \"" + (target.page?.name ?? "") + "\" chưa đủ quyền đăng bài; lịch vẫn được lưu nhưng sẽ thất bại khi tới giờ nếu chưa kết nối lại đủ quyền.");
        }
    }
    const occurrences = expandRecurrence(utc, timezone, recurrence);
    const schedules = [];
    for (const target of post.targets) {
        for (let i = 0; i < occurrences.length; i++) {
            const when = occurrences[i];
            const slot = i === 0 ? { post, target } : await clonePostForOccurrence(db, post, target, args.userId, when);
            const schedule = await db.publishingSchedule.create({ data: {
                    organizationId: args.organizationId, campaignId: post.campaignId,
                    postId: slot.post.id, postPageTargetId: slot.target.id,
                    facebookPageId: target.facebookPageId, scheduledAt: when, timezone,
                    recurrenceRule: recurrence ? JSON.stringify(recurrence) : null,
                    status: "PENDING", isPaused: false,
                } });
            const job = await db.publishingJob.create({ data: {
                    organizationId: args.organizationId, campaignId: post.campaignId, scheduleId: schedule.id,
                    postId: slot.post.id, postPageTargetId: slot.target.id, facebookPageId: target.facebookPageId,
                    idempotencyKey: jobIdempotencyKey(slot.post.id, slot.target.id, when),
                    scheduledAt: when, timezone, status: "QUEUED", maxAttempts: maxPublishAttempts(),
                } });
            await db.postPageTarget.update({ where: { id: slot.target.id }, data: {
                    status: "PENDING_PUBLISH", plannedScheduledAt: when, timezone, lastError: null, lastErrorCode: null,
                } });
            const queueWarning = await enqueueJob(db, job, schedule, deps);
            if (queueWarning && !warnings.includes(queueWarning))
                warnings.push(queueWarning);
            schedules.push({ ...schedule, page: target.page, post: slot.post, target: { ...slot.target, status: "PENDING_PUBLISH" }, jobs: [job] });
        }
    }
    await refreshPostStatus(db, post.id);
    await audit(db, args.organizationId, args.userId, "publishing.schedule", "SUCCESS", { postId: post.id, scheduleCount: schedules.length, scheduledAt: utc.toISOString(), timezone });
    return { schedules: schedules.map(scheduleToDto), warnings };
}
const SCHEDULE_INCLUDE = {
    post: { select: { id: true, title: true, body: true, campaignId: true } },
    page: { select: { id: true, name: true, pictureUrl: true } },
    target: { select: { id: true, status: true, facebookPostId: true, lastError: true } },
    jobs: { orderBy: { createdAt: "desc" }, take: 1 },
};
export async function listSchedules(db, args) {
    const where = { organizationId: args.organizationId, deletedAt: null };
    if (args.from || args.to) {
        where.scheduledAt = {};
        if (args.from)
            where.scheduledAt.gte = new Date(args.from);
        if (args.to)
            where.scheduledAt.lte = new Date(args.to);
        if ((args.from && Number.isNaN(where.scheduledAt.gte.getTime())) ||
            (args.to && Number.isNaN(where.scheduledAt.lte.getTime()))) {
            throw new ValidationError("Khoảng thời gian lịch đăng không hợp lệ");
        }
    }
    if (args.status)
        where.status = args.status;
    const rows = await db.publishingSchedule.findMany({
        where, include: SCHEDULE_INCLUDE, orderBy: { scheduledAt: "asc" }, take: 500,
    });
    return { schedules: rows.map(scheduleToDto) };
}
async function loadSchedule(db, organizationId, id) {
    return db.publishingSchedule.findFirst({
        where: { id, organizationId, deletedAt: null }, include: SCHEDULE_INCLUDE,
    });
}
export async function cancelSchedule(db, args, deps = defaultDeps) {
    const schedule = await loadSchedule(db, args.organizationId, args.id);
    if (!schedule)
        return null;
    if (schedule.status === "COMPLETED")
        throw new ValidationError("Lịch đăng này đã hoàn thành, không huỷ được");
    if (schedule.status === "CANCELLED")
        return { schedule: scheduleToDto(schedule) };
    const jobs = await db.publishingJob.findMany({ where: { scheduleId: schedule.id, status: { in: ["QUEUED", "PROCESSING"] } } });
    for (const job of jobs) {
        if (job.status === "PROCESSING")
            throw new ValidationError("Bài viết đang được xử lý đăng, không huỷ được lúc này");
        await deps.queue.remove(job.idempotencyKey).catch(() => undefined);
        await db.publishingJob.update({ where: { id: job.id }, data: { status: "CANCELLED", finishedAt: new Date() } });
        await writeLog(db, job, "INFO", "Lịch đăng đã bị huỷ bởi người dùng.");
    }
    await db.publishingSchedule.update({ where: { id: schedule.id }, data: {
            status: "CANCELLED", cancelledAt: new Date(), isPaused: false,
        } });
    if (schedule.postPageTargetId) {
        await db.postPageTarget.updateMany({
            where: { id: schedule.postPageTargetId, status: { in: ["PENDING_PUBLISH", "PLANNED"] } },
            data: { status: "CANCELLED" },
        }).catch(() => undefined);
    }
    await refreshPostStatus(db, schedule.postId);
    await audit(db, args.organizationId, args.userId, "publishing.schedule.cancel", "SUCCESS", { scheduleId: schedule.id });
    return { schedule: scheduleToDto({ ...schedule, status: "CANCELLED" }) };
}
export async function rescheduleSchedule(db, args, deps = defaultDeps) {
    const schedule = await loadSchedule(db, args.organizationId, args.id);
    if (!schedule)
        return null;
    if (schedule.status !== "PENDING" && schedule.status !== "PAUSED") {
        throw new ValidationError("Chỉ đổi giờ được lịch đang chờ đăng hoặc đang tạm dừng");
    }
    const raw = (args.input ?? {});
    const { utc, timezone } = parseScheduleInstant({
        scheduledAt: raw.scheduledAt, timezone: raw.timezone ?? schedule.timezone,
    });
    const job = await db.publishingJob.findFirst({
        where: { scheduleId: schedule.id, status: "QUEUED" }, orderBy: { createdAt: "desc" },
    });
    if (!job)
        throw new ValidationError("Không còn job đang chờ cho lịch đăng này");
    await deps.queue.remove(job.idempotencyKey).catch(() => undefined);
    const updatedJob = await db.publishingJob.update({ where: { id: job.id }, data: {
            scheduledAt: utc, timezone,
            idempotencyKey: jobIdempotencyKey(schedule.postId, schedule.postPageTargetId, utc),
        } });
    const updated = await db.publishingSchedule.update({ where: { id: schedule.id }, data: {
            scheduledAt: utc, timezone,
        } });
    if (schedule.postPageTargetId) {
        await db.postPageTarget.update({ where: { id: schedule.postPageTargetId }, data: {
                plannedScheduledAt: utc, timezone,
            } }).catch(() => undefined);
    }
    const warnings = [];
    if (schedule.status === "PENDING") {
        const w = await enqueueJob(db, updatedJob, updated, deps);
        if (w)
            warnings.push(w);
    }
    await writeLog(db, updatedJob, "INFO", "Lịch đăng đã đổi giờ sang " + utc.toISOString() + " (" + timezone + ").");
    await audit(db, args.organizationId, args.userId, "publishing.schedule.reschedule", "SUCCESS", { scheduleId: schedule.id, scheduledAt: utc.toISOString() });
    return { schedule: scheduleToDto({ ...schedule, ...updated, jobs: [updatedJob] }), warnings };
}
export async function retryJob(db, args, deps = defaultDeps) {
    const job = await db.publishingJob.findFirst({
        where: { id: args.jobId, organizationId: args.organizationId },
        include: { page: { select: { id: true, name: true } }, post: { select: { id: true, title: true } } },
    });
    if (!job)
        return null;
    if (job.status !== "FAILED")
        throw new ValidationError("Chỉ thử lại được job đăng bài đã thất bại");
    const target = await loadTarget(db, args.organizationId, job.postPageTargetId);
    if (!target)
        throw new ValidationError("Không tìm thấy Fanpage đích của job này");
    if (target.status === "NEEDS_REAUTH") {
        throw new ValidationError("Fanpage cần kết nối lại (token hết hạn) trước khi thử đăng lại.");
    }
    if (target.lastErrorCode === -1 && !args.confirmUnknown) {
        throw new ValidationError("Lần đăng trước không rõ kết quả từ Meta. Hãy kiểm tra Fanpage trước; nếu bài chưa xuất hiện, xác nhận thử lại để tránh đăng trùng.");
    }
    const now = new Date();
    const updated = await db.publishingJob.update({ where: { id: job.id }, data: {
            status: "QUEUED", retryCount: 0, scheduledAt: now, lastError: null, finishedAt: null,
            idempotencyKey: jobIdempotencyKey(job.postId, job.postPageTargetId, now) + ":retry:" + now.getTime(),
        } });
    if (job.scheduleId) {
        await db.publishingSchedule.update({ where: { id: job.scheduleId }, data: {
                status: "PENDING", scheduledAt: now, cancelledAt: null,
            } }).catch(() => undefined);
    }
    await db.postPageTarget.update({ where: { id: target.id }, data: {
            status: "PENDING_PUBLISH", lastError: null, lastErrorCode: null,
        } });
    const warning = await enqueueJob(db, updated, null, deps);
    await writeLog(db, updated, "INFO", "Người dùng yêu cầu thử đăng lại thủ công.");
    await audit(db, args.organizationId, args.userId, "publishing.job.retry", "SUCCESS", { jobId: job.id });
    return { job: jobToDto({ ...job, ...updated }), warnings: warning ? [warning] : [] };
}
export async function retrySchedule(db, args, deps = defaultDeps) {
    const schedule = await loadSchedule(db, args.organizationId, args.id);
    if (!schedule)
        return null;
    const job = await db.publishingJob.findFirst({
        where: { scheduleId: schedule.id, status: "FAILED" }, orderBy: { createdAt: "desc" },
    });
    if (!job)
        throw new ValidationError("Lịch đăng này không có job thất bại để thử lại");
    return retryJob(db, { organizationId: args.organizationId, userId: args.userId, jobId: job.id, confirmUnknown: args.confirmUnknown }, deps);
}
export async function listFailedJobs(db, organizationId) {
    const rows = await db.publishingJob.findMany({
        where: { organizationId, status: "FAILED" },
        include: { page: { select: { id: true, name: true } }, post: { select: { id: true, title: true } } },
        orderBy: { finishedAt: "desc" }, take: 100,
    });
    return { jobs: rows.map(jobToDto) };
}
export async function listPublishingLogs(db, organizationId, limit = 100) {
    const rows = await db.publishingLog.findMany({
        where: { organizationId }, orderBy: { createdAt: "desc" },
        take: Math.min(500, Math.max(1, limit)),
        include: { job: { select: { id: true, postId: true, facebookPageId: true, status: true } } },
    });
    return { logs: rows.map((l) => ({
            id: l.id, jobId: l.jobId, level: l.level, message: l.message,
            metaErrorCode: l.metaErrorCode, metaErrorSubcode: l.metaErrorSubcode,
            jobStatus: l.job?.status ?? null,
            createdAt: l.createdAt ? new Date(l.createdAt).toISOString() : null,
        })) };
}
export async function setCampaignPaused(db, args, deps = defaultDeps) {
    const campaign = await db.campaign.findFirst({
        where: { id: args.campaignId, organizationId: args.organizationId, deletedAt: null },
    });
    if (!campaign)
        return null;
    await db.campaign.update({ where: { id: campaign.id }, data: { isPaused: args.paused } });
    const schedules = await db.publishingSchedule.findMany({
        where: { organizationId: args.organizationId, campaignId: campaign.id,
            status: args.paused ? "PENDING" : "PAUSED" },
    });
    const warnings = [];
    for (const schedule of schedules) {
        await db.publishingSchedule.update({ where: { id: schedule.id }, data: {
                status: args.paused ? "PAUSED" : "PENDING", isPaused: args.paused,
            } });
        const jobs = await db.publishingJob.findMany({ where: { scheduleId: schedule.id, status: "QUEUED" } });
        for (const job of jobs) {
            if (args.paused)
                await deps.queue.remove(job.idempotencyKey).catch(() => undefined);
            else {
                const w = await enqueueJob(db, job, schedule, deps);
                if (w && !warnings.includes(w))
                    warnings.push(w);
            }
        }
    }
    await audit(db, args.organizationId, args.userId, args.paused ? "publishing.campaign.pause" : "publishing.campaign.resume", "SUCCESS", { campaignId: campaign.id, scheduleCount: schedules.length });
    return { campaign: { id: campaign.id, name: campaign.name, isPaused: args.paused },
        affectedSchedules: schedules.length, warnings };
}
/** Worker entry: execute one queued job from PostgreSQL truth. */
export async function executeJob(db, jobId, deps = defaultDeps) {
    const job = await db.publishingJob.findFirst({ where: { id: jobId } });
    if (!job)
        throw new Error("Không tìm thấy job đăng bài " + jobId);
    if (job.status === "CANCELLED" || job.status === "SUCCEEDED")
        return { skipped: true, status: job.status };
    if (job.scheduleId) {
        const schedule = await db.publishingSchedule.findFirst({ where: { id: job.scheduleId } });
        if (!schedule || schedule.status === "CANCELLED" || schedule.status === "PAUSED" || schedule.isPaused) {
            return { skipped: true, status: schedule?.status ?? "MISSING" };
        }
    }
    if (job.campaignId) {
        const campaign = await db.campaign.findFirst({ where: { id: job.campaignId } });
        if (campaign?.isPaused)
            return { skipped: true, status: "CAMPAIGN_PAUSED" };
    }
    // Module 11: a scheduled job executing >15 minutes late notifies once.
    const lateMs = Date.now() - new Date(job.scheduledAt).getTime();
    if (lateMs > 15 * 60 * 1000 && (job.retryCount ?? 0) === 0) {
        await notify(db, job.organizationId, "JOB_DELAYED", "Lịch đăng bài bị chậm", "Một bài hẹn giờ đang đăng chậm " + Math.round(lateMs / 60000) +
            " phút so với lịch (máy chủ/worker có thể đã tạm dừng). Hệ thống vẫn đăng ngay khi worker hoạt động lại.");
    }
    try {
        return await publishTarget(db, {
            organizationId: job.organizationId, userId: null, targetId: job.postPageTargetId, job,
            allowAutoRetry: true,
        }, deps);
    }
    catch (err) {
        if (err instanceof RetryablePublishError)
            throw err; // BullMQ backoff retry
        if (err instanceof ValidationError) {
            // Misconfiguration at due time (no Meta App/token/permission): fail honestly.
            const needsReauth = /token|kết nối lại/i.test(err.message);
            await db.postPageTarget.updateMany({
                where: { id: job.postPageTargetId, status: { in: ["PENDING_PUBLISH", "PLANNED", "PROCESSING"] } },
                data: { status: needsReauth ? "NEEDS_REAUTH" : "FAILED", lastError: err.message },
            }).catch(() => undefined);
            await db.publishingJob.update({ where: { id: job.id }, data: {
                    status: "FAILED", lastError: err.message, finishedAt: new Date(),
                } }).catch(() => undefined);
            if (job.scheduleId) {
                await db.publishingSchedule.update({ where: { id: job.scheduleId }, data: { status: "FAILED" } }).catch(() => undefined);
            }
            await writeLog(db, job, "ERROR", err.message);
            await refreshPostStatus(db, job.postId);
            return { status: needsReauth ? "NEEDS_REAUTH" : "FAILED", error: err.message };
        }
        throw err;
    }
}
/** On worker start: re-enqueue every QUEUED job (overdue ones run immediately).
 *  Deterministic BullMQ jobIds make this safe against duplicates. */
export async function reconcileQueuedJobs(db, deps = defaultDeps) {
    const jobs = await db.publishingJob.findMany({
        where: { status: "QUEUED" }, orderBy: { scheduledAt: "asc" }, take: 1000,
    });
    let enqueued = 0;
    let overdue = 0;
    const warnings = [];
    for (const job of jobs) {
        if (job.scheduleId) {
            const schedule = await db.publishingSchedule.findFirst({ where: { id: job.scheduleId } });
            if (!schedule || schedule.status !== "PENDING" || schedule.isPaused)
                continue;
        }
        if (job.campaignId) {
            const campaign = await db.campaign.findFirst({ where: { id: job.campaignId } });
            if (campaign?.isPaused)
                continue;
        }
        if (new Date(job.scheduledAt).getTime() <= Date.now())
            overdue += 1;
        const warning = await enqueueJob(db, job, null, deps);
        if (warning) {
            if (!warnings.includes(warning))
                warnings.push(warning);
        }
        else
            enqueued += 1;
    }
    return { totalQueued: jobs.length, enqueued, overdue, warnings };
}
export { backoffDelayMs };
