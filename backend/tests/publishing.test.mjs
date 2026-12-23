// Phase 5 tests. MOCK Meta responses live ONLY in this test file; production
// code never fabricates a publish success.
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import {
  classifyPublish, buildFeedParams, buildCaption, parsePublishId, classifyMetaError,
  zonedLocalToUtc, parseScheduleInstant, expandRecurrence, validateRecurrence,
} from "../src/modules/publishing/publishLogic.ts";
import { MetaPublisher, AmbiguousPublishError } from "../src/modules/publishing/metaPublisher.ts";
import {
  publishNow, schedulePost, cancelSchedule, rescheduleSchedule, retryJob,
  executeJob, reconcileQueuedJobs, setCampaignPaused, listSchedules, RetryablePublishError,
} from "../src/modules/publishing/publishing.service.ts";
import { encryptToken } from "../src/utils/encryption.ts";
import { hasPermission } from "../src/utils/rbac.ts";
import { MetaApiError } from "../src/modules/facebook/metaErrors.ts";

const KEY = randomBytes(32);
let seq = 0;
const id = (p) => p + (++seq);

function match(row, where = {}) {
  return Object.entries(where).every(([k, v]) => {
    if (v && typeof v === "object" && !(v instanceof Date)) {
      if (Array.isArray(v.in)) return v.in.includes(row[k]);
      if (v.gte && new Date(row[k]) < v.gte) return false;
      if (v.lte && new Date(row[k]) > v.lte) return false;
      return true;
    }
    return row[k] === v;
  });
}
function model(rows) {
  return {
    rows,
    async findFirst({ where } = {}) { return rows.find((r) => match(r, where)) ?? null; },
    async findMany({ where, take } = {}) {
      const found = rows.filter((r) => match(r, where));
      return take ? found.slice(0, take) : found;
    },
    async create({ data }) { const row = { id: id("row"), createdAt: new Date(), deletedAt: null, cancelledAt: null, ...data }; rows.push(row); return row; },
    async update({ where, data }) {
      const row = rows.find((r) => match(r, where));
      if (!row) throw new Error("not found");
      Object.assign(row, data); return row;
    },
    async updateMany({ where, data }) {
      const found = rows.filter((r) => match(r, where));
      found.forEach((r) => Object.assign(r, data));
      return { count: found.length };
    },
    async count({ where } = {}) { return rows.filter((r) => match(r, where)).length; },
  };
}

function makeDb() {
  const page = {
    id: "page-row-1", organizationId: "org1", pageId: "111222333", name: "Page Test",
    pictureUrl: null, status: "CONNECTED", publishCapable: true, deletedAt: null,
    token: { ciphertext: encryptToken("PAGE_TOKEN_MOCK", KEY), revokedAt: null },
  };
  const post = {
    id: "post1", organizationId: "org1", campaignId: "camp1", title: "Bài test",
    body: "Nội dung bài viết", linkUrl: null, ctaText: null, category: "sales",
    status: "DRAFT", mediaIds: [], deletedAt: null,
  };
  const target = {
    id: "target1", postId: "post1", facebookPageId: "page-row-1",
    customBody: null, customLinkUrl: null, customCtaText: null, customMediaIds: null,
    plannedScheduledAt: null, timezone: "Asia/Ho_Chi_Minh", status: "DRAFT",
    facebookPostId: null, publishedAt: null, lastError: null, lastErrorCode: null,
    post, page,
  };
  post.targets = [target];
  const db = {
    contentPost: model([post]),
    postPageTarget: model([target]),
    facebookPage: model([page]),
    mediaAsset: model([]),
    campaign: model([{ id: "camp1", organizationId: "org1", name: "Chiến dịch", isPaused: false, deletedAt: null }]),
    publishingSchedule: model([]),
    publishingJob: model([]),
    publishingLog: model([]),
    auditLog: model([]),
    notification: model([]),
  };
  // Nested-create support for recurring clones + schedule includes.
  const origCreate = db.contentPost.create;
  db.contentPost.create = async ({ data }) => {
    const row = await origCreate({ data: { ...data, targets: undefined } });
    row.targets = [];
    for (const t of data.targets?.create ?? []) {
      const targetRow = { id: id("target"), postId: row.id, facebookPostId: null, publishedAt: null,
        lastError: null, lastErrorCode: null, post: row, page, ...t };
      db.postPageTarget.rows.push(targetRow);
      row.targets.push(targetRow);
    }
    return row;
  };
  const origSchedFind = db.publishingSchedule.findMany;
  db.publishingSchedule.findMany = async (args) => {
    const rows = await origSchedFind(args);
    return rows.map((s) => ({ ...s, page, post: db.contentPost.rows.find((p) => p.id === s.postId),
      target: db.postPageTarget.rows.find((t) => t.id === s.postPageTargetId),
      jobs: db.publishingJob.rows.filter((j) => j.scheduleId === s.id) }));
  };
  const origSchedFirst = db.publishingSchedule.findFirst;
  db.publishingSchedule.findFirst = async (args) => {
    const s = await origSchedFirst(args);
    return s ? { ...s, page, post, target: db.postPageTarget.rows.find((t) => t.id === s.postPageTargetId),
      jobs: db.publishingJob.rows.filter((j) => j.scheduleId === s.id) } : null;
  };
  return { db, page, post, target };
}

function makeDeps(publisher) {
  const queueCalls = { enqueued: [], removed: [] };
  return {
    deps: {
      publisher: () => publisher,
      queue: {
        async enqueue(data, delayMs) { queueCalls.enqueued.push({ data, delayMs }); },
        async remove(jobId) { queueCalls.removed.push(jobId); },
        async health() { return { ok: true, messageVi: "ok" }; },
      },
      loadMediaBytes: async () => Buffer.from("fake-bytes"),
      encryptionKey: () => KEY,
    },
    queueCalls,
  };
}
const okPublisher = (calls) => ({
  async publishFeed(pageId, token, input) { calls.push({ kind: "feed", pageId, token, input }); return "111222333_999"; },
  async publishPhoto() { calls.push({ kind: "photo" }); return "111222333_1000"; },
  async publishAlbum() { calls.push({ kind: "album" }); return "111222333_1001"; },
  async publishVideo() { calls.push({ kind: "video" }); return "555666777"; },
});

test("phân loại đăng: text/ảnh/album/video, trộn video+ảnh bị từ chối", () => {
  assert.equal(classifyPublish([]), "feed");
  assert.equal(classifyPublish([{ id: "1", mediaType: "IMAGE" }]), "photo");
  assert.equal(classifyPublish([{ id: "1", mediaType: "IMAGE" }, { id: "2", mediaType: "IMAGE" }]), "album");
  assert.equal(classifyPublish([{ id: "1", mediaType: "VIDEO" }]), "video");
  assert.throws(() => classifyPublish([{ id: "1", mediaType: "VIDEO" }, { id: "2", mediaType: "IMAGE" }]), /không trộn/);
});

test("buildFeedParams album attached_media + caption không bịa CTA", () => {
  const params = buildFeedParams({ body: "Xin chào", attachedMediaIds: ["10", "11"] });
  assert.equal(params.message, "Xin chào");
  assert.equal(params["attached_media[0]"], JSON.stringify({ media_fbid: "10" }));
  assert.equal(buildCaption("Nội dung", null, null), "Nội dung");
  assert.equal(buildCaption("Nội dung", "Inbox ngay", "https://example.com"), "Nội dung\n\nInbox ngay\n\nhttps://example.com");
});

test("parsePublishId chỉ chấp nhận ID Meta hợp lệ", () => {
  assert.equal(parsePublishId({ id: "111_222" }), "111_222");
  assert.equal(parsePublishId({ id: "333", post_id: "111_444" }), "111_444");
  assert.equal(parsePublishId({}), null);
  assert.equal(parsePublishId({ id: "khong-phai-id" }), null);
  assert.equal(parsePublishId(null), null);
});

test("phân loại lỗi Meta: 190 cần xác thực lại, rate limit retryable, 200 thiếu quyền", () => {
  assert.equal(classifyMetaError(190).targetStatus, "NEEDS_REAUTH");
  assert.equal(classifyMetaError(190).retryable, false);
  assert.equal(classifyMetaError(613).retryable, true);
  assert.equal(classifyMetaError(32).retryable, true);
  assert.match(classifyMetaError(200).messageVi, /Thiếu quyền/);
});

test("múi giờ Asia/Ho_Chi_Minh: 09:00 local = 02:00 UTC; lịch lặp hằng tuần giữ giờ local", () => {
  assert.equal(zonedLocalToUtc("2027-01-01T09:00", "Asia/Ho_Chi_Minh").toISOString(), "2027-01-01T02:00:00.000Z");
  const parsed = parseScheduleInstant({ scheduledAt: "2027-01-01T09:00", timezone: "Asia/Ho_Chi_Minh" }, new Date("2026-12-23T00:00:00Z"));
  assert.equal(parsed.utc.toISOString(), "2027-01-01T02:00:00.000Z");
  assert.throws(() => parseScheduleInstant({ scheduledAt: "2020-01-01T09:00" }), /tương lai/);
  const occ = expandRecurrence(parsed.utc, "Asia/Ho_Chi_Minh", { frequency: "weekly", interval: 1, count: 3 });
  assert.deepEqual(occ.map((d) => d.toISOString()), [
    "2027-01-01T02:00:00.000Z", "2027-01-08T02:00:00.000Z", "2027-01-15T02:00:00.000Z",
  ]);
  assert.throws(() => validateRecurrence({ frequency: "monthly", count: 2 }), /hằng ngày|hằng tuần/);
});

const MOCK_CONFIG = { appId: "app", appSecret: "secret", graphApiVersion: "v21.0", redirectUri: "http://localhost/cb", frontendUrl: "http://localhost" };
function mockFetch(calls, responder) {
  return async (url, init) => {
    calls.push({ url, init, fields: Object.fromEntries(init.body.entries()) });
    const body = responder(url, init);
    return { ok: !body.error, status: body.error ? 400 : 200, json: async () => body };
  };
}

test("MetaPublisher MOCK: feed/photo/album/video đúng endpoint và field", async () => {
  const calls = [];
  const publisher = new MetaPublisher(MOCK_CONFIG, mockFetch(calls, (url, init) => {
    const published = init.body.get("published");
    if (url.endsWith("/photos") && published === "false") return { id: "900" + calls.length };
    if (url.endsWith("/videos")) return { id: "555666777" };
    return { id: "111222333_999" };
  }));
  assert.equal(await publisher.publishFeed("111222333", "TOK", { body: "Hi", linkUrl: "https://example.com" }), "111222333_999");
  assert.match(calls[0].url, /graph\.facebook\.com\/v21\.0\/111222333\/feed$/);
  assert.equal(calls[0].fields.link, "https://example.com");
  assert.equal(calls[0].init.headers.Authorization, "Bearer TOK");
  const file = { fileName: "a.jpg", mimeType: "image/jpeg", body: Buffer.from("x") };
  await publisher.publishPhoto("111222333", "TOK", { body: "Ảnh", file });
  assert.match(calls[1].url, /\/photos$/);
  assert.equal(calls[1].fields.published, "true");
  await publisher.publishAlbum("111222333", "TOK", { body: "Album", files: [file, file] });
  assert.match(calls[2].url, /\/photos$/); assert.equal(calls[2].fields.published, "false");
  assert.match(calls[4].url, /\/feed$/);
  assert.ok(calls[4].fields["attached_media[0]"]);
  assert.equal(await publisher.publishVideo("111222333", "TOK", { body: "Video", file: { ...file, fileName: "v.mp4", mimeType: "video/mp4" } }), "555666777");
  assert.match(calls[5].url, /\/videos$/);
});

test("MetaPublisher MOCK: không có ID hợp lệ hoặc mất mạng = ambiguous, không coi là thành công", async () => {
  const noId = new MetaPublisher(MOCK_CONFIG, mockFetch([], () => ({})));
  await assert.rejects(() => noId.publishFeed("1", "T", { body: "x" }), AmbiguousPublishError);
  const offline = new MetaPublisher(MOCK_CONFIG, async () => { throw new Error("network"); });
  await assert.rejects(() => offline.publishFeed("1", "T", { body: "x" }), AmbiguousPublishError);
  const expired = new MetaPublisher(MOCK_CONFIG, mockFetch([], () => ({ error: { code: 190, message: "expired" } })));
  await assert.rejects(() => expired.publishFeed("1", "T", { body: "x" }),
    (err) => err instanceof MetaApiError && err.code === 190);
});

test("publishNow thành công lưu facebookPostId; đăng lại không gọi Meta lần hai (idempotency)", async () => {
  const { db, target } = makeDb();
  const calls = [];
  const { deps } = makeDeps(okPublisher(calls));
  const result = await publishNow(db, { organizationId: "org1", userId: "u1", postId: "post1" }, deps);
  assert.equal(result.results[0].status, "PUBLISHED");
  assert.equal(result.results[0].facebookPostId, "111222333_999");
  assert.equal(target.status, "PUBLISHED");
  assert.ok(target.publishedAt);
  assert.equal(calls[0].token, "PAGE_TOKEN_MOCK"); // decrypted server-side only
  const again = await publishNow(db, { organizationId: "org1", userId: "u1", postId: "post1" }, deps);
  assert.equal(again.results[0].status, "PUBLISHED");
  assert.equal(calls.length, 1);
});

test("publishNow chưa cấu hình Meta: lỗi 503 tiếng Việt, trạng thái không đổi", async () => {
  const { db, target } = makeDb();
  const { deps } = makeDeps(null);
  await assert.rejects(
    () => publishNow(db, { organizationId: "org1", userId: "u1", postId: "post1" }, deps),
    (err) => err.status === 503 && /Chưa cấu hình Meta App/.test(err.message));
  assert.equal(target.status, "DRAFT");
  assert.equal(target.facebookPostId, null);
});

test("lỗi 190: target NEEDS_REAUTH, Page TOKEN_EXPIRED, không đánh dấu đã đăng", async () => {
  const { db, target, page } = makeDb();
  const publisher = { async publishFeed() { throw new MetaApiError({ code: 190, rawMessage: "expired" }); } };
  const { deps } = makeDeps(publisher);
  const result = await publishNow(db, { organizationId: "org1", userId: "u1", postId: "post1" }, deps);
  assert.equal(result.results[0].status, "NEEDS_REAUTH");
  assert.equal(target.facebookPostId, null);
  assert.equal(page.status, "TOKEN_EXPIRED");
  assert.equal(db.publishingLog.rows[0].metaErrorCode, 190);
});

test("kết quả ambiguous: FAILED mã -1, retry thủ công phải xác nhận đã kiểm tra Fanpage", async () => {
  const { db, target } = makeDb();
  const publisher = { async publishFeed() { throw new AmbiguousPublishError("lost"); } };
  const { deps } = makeDeps(publisher);
  const result = await publishNow(db, { organizationId: "org1", userId: "u1", postId: "post1" }, deps);
  assert.equal(result.results[0].status, "FAILED");
  assert.match(result.results[0].error, /không rõ bài đã đăng hay chưa/);
  assert.equal(target.lastErrorCode, -1);
  const job = db.publishingJob.rows[0];
  await assert.rejects(
    () => retryJob(db, { organizationId: "org1", userId: "u1", jobId: job.id }, deps), /kiểm tra Fanpage/);
  const retried = await retryJob(db, { organizationId: "org1", userId: "u1", jobId: job.id, confirmUnknown: true }, deps);
  assert.equal(retried.job.status, "QUEUED");
});

test("lên lịch: tạo schedule+job, enqueue delay đúng, trùng lịch đang chờ bị chặn; huỷ + đổi giờ", async () => {
  const { db, target } = makeDb();
  const { deps, queueCalls } = makeDeps(okPublisher([]));
  const future = new Date(Date.now() + 3600_000);
  const local = new Date(future.getTime() + 7 * 3600_000).toISOString().slice(0, 16);
  const result = await schedulePost(db, { organizationId: "org1", userId: "u1", postId: "post1",
    input: { scheduledAt: local, timezone: "Asia/Ho_Chi_Minh" } }, deps);
  assert.equal(result.schedules.length, 1);
  assert.equal(target.status, "PENDING_PUBLISH");
  assert.equal(queueCalls.enqueued.length, 1);
  assert.ok(queueCalls.enqueued[0].delayMs > 3500_000 && queueCalls.enqueued[0].delayMs <= 3600_000);
  await assert.rejects(() => schedulePost(db, { organizationId: "org1", userId: "u1", postId: "post1",
    input: { scheduledAt: local, timezone: "Asia/Ho_Chi_Minh" } }, deps), /đã có lịch đăng đang chờ/);
  const scheduleId = result.schedules[0].id;
  const later = new Date(Date.now() + 2 * 3600_000 + 7 * 3600_000).toISOString().slice(0, 16);
  const moved = await rescheduleSchedule(db, { organizationId: "org1", userId: "u1", id: scheduleId,
    input: { scheduledAt: later } }, deps);
  assert.ok(new Date(moved.schedule.scheduledAt) > future);
  assert.equal(queueCalls.removed.length, 1);
  const cancelled = await cancelSchedule(db, { organizationId: "org1", userId: "u1", id: scheduleId }, deps);
  assert.equal(cancelled.schedule.status, "CANCELLED");
  assert.equal(target.status, "CANCELLED");
  assert.equal(db.publishingJob.rows[0].status, "CANCELLED");
});

test("lịch lặp hằng tuần: mỗi lượt một bài/target riêng", async () => {
  const { db } = makeDb();
  const { deps, queueCalls } = makeDeps(okPublisher([]));
  const local = new Date(Date.now() + 3600_000 + 7 * 3600_000).toISOString().slice(0, 16);
  const result = await schedulePost(db, { organizationId: "org1", userId: "u1", postId: "post1",
    input: { scheduledAt: local, timezone: "Asia/Ho_Chi_Minh", recurrence: { frequency: "weekly", interval: 1, count: 3 } } }, deps);
  assert.equal(result.schedules.length, 3);
  assert.equal(db.contentPost.rows.length, 3);
  assert.equal(queueCalls.enqueued.length, 3);
  const times = result.schedules.map((s) => new Date(s.scheduledAt).getTime());
  assert.equal(times[1] - times[0], 7 * 24 * 3600_000);
});

test("worker executeJob rate limit: ném Retryable, target chờ đăng, retryCount tăng", async () => {
  const { db, target } = makeDb();
  const publisher = { async publishFeed() { throw new MetaApiError({ code: 613, rawMessage: "rate" }); } };
  const { deps } = makeDeps(publisher);
  const local = new Date(Date.now() + 3600_000 + 7 * 3600_000).toISOString().slice(0, 16);
  await schedulePost(db, { organizationId: "org1", userId: "u1", postId: "post1",
    input: { scheduledAt: local, timezone: "Asia/Ho_Chi_Minh" } }, deps);
  const job = db.publishingJob.rows[0];
  await assert.rejects(() => executeJob(db, job.id, deps), RetryablePublishError);
  assert.equal(target.status, "PENDING_PUBLISH");
  assert.equal(job.status, "QUEUED");
  assert.equal(job.retryCount, 1);
});

test("tạm dừng/tiếp tục chiến dịch gỡ và nạp lại job; reconcile nạp job quá hạn", async () => {
  const { db } = makeDb();
  const { deps, queueCalls } = makeDeps(okPublisher([]));
  const local = new Date(Date.now() + 3600_000 + 7 * 3600_000).toISOString().slice(0, 16);
  await schedulePost(db, { organizationId: "org1", userId: "u1", postId: "post1",
    input: { scheduledAt: local, timezone: "Asia/Ho_Chi_Minh" } }, deps);
  const paused = await setCampaignPaused(db, { organizationId: "org1", userId: "u1", campaignId: "camp1", paused: true }, deps);
  assert.equal(paused.affectedSchedules, 1);
  assert.equal(queueCalls.removed.length, 1);
  const skipped = await executeJob(db, db.publishingJob.rows[0].id, deps);
  assert.equal(skipped.skipped, true);
  const resumed = await setCampaignPaused(db, { organizationId: "org1", userId: "u1", campaignId: "camp1", paused: false }, deps);
  assert.equal(resumed.affectedSchedules, 1);
  db.publishingJob.rows[0].scheduledAt = new Date(Date.now() - 60000); // overdue
  const summary = await reconcileQueuedJobs(db, deps);
  assert.equal(summary.overdue, 1);
  assert.equal(summary.enqueued, 1);
});

test("RBAC Phase 5: Creator lên lịch được nhưng không đăng ngay; Viewer chỉ xem", () => {
  assert.equal(hasPermission("CONTENT_CREATOR", "content:schedule"), true);
  assert.equal(hasPermission("CONTENT_CREATOR", "content:publish"), false);
  assert.equal(hasPermission("MARKETING_MANAGER", "content:publish"), true);
  assert.equal(hasPermission("ADMIN", "content:publish"), true);
  assert.equal(hasPermission("VIEWER", "content:publish"), false);
  assert.equal(hasPermission("VIEWER", "content:schedule"), false);
  assert.equal(hasPermission("VIEWER", "content:view"), true);
});

test("cách ly tổ chức: tổ chức khác không thấy lịch, không đăng được bài", async () => {
  const { db } = makeDb();
  const { deps } = makeDeps(okPublisher([]));
  const local = new Date(Date.now() + 3600_000 + 7 * 3600_000).toISOString().slice(0, 16);
  await schedulePost(db, { organizationId: "org1", userId: "u1", postId: "post1",
    input: { scheduledAt: local, timezone: "Asia/Ho_Chi_Minh" } }, deps);
  assert.equal((await listSchedules(db, { organizationId: "org2" })).schedules.length, 0);
  assert.equal(await publishNow(db, { organizationId: "org2", userId: "u2", postId: "post1" }, deps), null);
});
