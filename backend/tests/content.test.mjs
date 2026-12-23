// Phase 3 tests — post validation, multi-Page customization, media
// validation, RBAC, org isolation. Fake DB only in this file.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  CONTENT_CATEGORIES, validatePostInput, resolveTargetContent, postStatusLabel,
} from "../src/modules/posts/postValidation.ts";
import { validateMediaUpload, sanitizeFileName, mediaLimitsFromEnv } from "../src/modules/media/mediaValidation.ts";
import { signS3Request, buildStorageKey } from "../src/modules/media/mediaStorage.ts";
import { createPost, duplicatePost, listPosts, deletePost } from "../src/modules/posts/posts.service.ts";
import { uploadMedia, listMedia, getMediaFile, deleteMedia, mediaToDto } from "../src/modules/media/media.service.ts";
import { hasPermission } from "../src/utils/rbac.ts";

const LIMITS = { maxImageBytes: 1024, maxVideoBytes: 4096 };
const PNG_HEAD = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.alloc(8), Buffer.from([0, 0, 3, 0x20, 0, 0, 2, 0x58]), Buffer.alloc(16),
]); // width 800, height 600 in IHDR position
const MP4_HEAD = Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from("ftypisom"), Buffer.alloc(16)]);

// ---------- post validation ----------
test("12 nhóm nội dung đúng spec Module 4", () => {
  assert.equal(CONTENT_CATEGORIES.length, 12);
  assert.equal(CONTENT_CATEGORIES[0].labelVi, "Giới thiệu sản phẩm");
  assert.equal(CONTENT_CATEGORIES[11].labelVi, "Nội dung theo mùa và sự kiện");
});
test("bài nháp hợp lệ: không giờ dự kiến thì DRAFT, nhãn tiếng Việt", () => {
  const post = validatePostInput({ body: "Xin chào", category: "sales", targets: [{ facebookPageId: "p1" }] });
  assert.equal(post.status, "DRAFT");
  assert.equal(postStatusLabel("DRAFT"), "Bản nháp");
});
test("có giờ dự kiến tương lai thì PLANNED — không bao giờ PUBLISHED ở Phase 3", () => {
  const future = new Date(Date.now() + 3600_000).toISOString();
  const post = validatePostInput({ body: "Hẹn giờ", targets: [{ facebookPageId: "p1", plannedScheduledAt: future }] });
  assert.equal(post.status, "PLANNED");
  assert.match(postStatusLabel("PLANNED"), /chưa đăng/);
  assert.throws(
    () => validatePostInput({ body: "x", targets: [{ facebookPageId: "p1", plannedScheduledAt: new Date(Date.now() - 1000).toISOString() }] }),
    /tương lai/,
  );
});
test("bài trống, nhóm sai, link sai, Page trùng đều bị chặn bằng tiếng Việt", () => {
  assert.throws(() => validatePostInput({ body: "  " }), /cần có nội dung/);
  assert.throws(() => validatePostInput({ body: "x", category: "khong_co" }), /12 nhóm/);
  assert.throws(() => validatePostInput({ body: "x", linkUrl: "javascript:alert(1)" }), /http\/https/);
  assert.throws(() => validatePostInput({ body: "x", linkUrl: "khong-phai-link" }), /không phải đường link/);
  assert.throws(
    () => validatePostInput({ body: "x", targets: [{ facebookPageId: "p1" }, { facebookPageId: "p1" }] }),
    /bị trùng/,
  );
  assert.throws(
    () => validatePostInput({ body: "x", targets: [{ facebookPageId: "p1", timezone: "Sao/Hoa" }] }),
    /Múi giờ/,
  );
});
test("tuỳ biến từng Page: override thắng nội dung chung, không override thì dùng chung", () => {
  const post = { body: "Chung", linkUrl: "https://a.vn", ctaText: "Mua ngay", mediaIds: ["m1"] };
  const same = resolveTargetContent(post, {});
  assert.deepEqual(same, { body: "Chung", linkUrl: "https://a.vn", ctaText: "Mua ngay", mediaIds: ["m1"], customized: false });
  const custom = resolveTargetContent(post, { customBody: "Riêng", customMediaIds: ["m2", "m3"] });
  assert.equal(custom.body, "Riêng");
  assert.deepEqual(custom.mediaIds, ["m2", "m3"]);
  assert.equal(custom.linkUrl, "https://a.vn");
  assert.equal(custom.customized, true);
});

// ---------- media validation ----------
test("ảnh PNG thật qua được, đọc đúng kích thước", () => {
  const v = validateMediaUpload({ fileName: "anh.png", mimeType: "image/png", sizeBytes: PNG_HEAD.length, head: PNG_HEAD, limits: LIMITS });
  assert.equal(v.mediaType, "IMAGE");
  assert.equal(v.width, 800); assert.equal(v.height, 600);
});
test("video mp4 qua được; đuôi/MIME/dung lượng sai bị chặn", () => {
  const v = validateMediaUpload({ fileName: "clip.mp4", mimeType: "video/mp4", sizeBytes: MP4_HEAD.length, head: MP4_HEAD, limits: LIMITS });
  assert.equal(v.mediaType, "VIDEO");
  assert.throws(() => validateMediaUpload({ fileName: "x.exe", mimeType: "image/png", sizeBytes: 10, head: PNG_HEAD, limits: LIMITS }), /không được phép/);
  assert.throws(() => validateMediaUpload({ fileName: "x.png", mimeType: "image/jpeg", sizeBytes: PNG_HEAD.length, head: PNG_HEAD, limits: LIMITS }), /không khớp/);
  assert.throws(() => validateMediaUpload({ fileName: "x.png", mimeType: "image/png", sizeBytes: 2048, head: PNG_HEAD, limits: LIMITS }), /vượt quá dung lượng/);
  assert.throws(() => validateMediaUpload({ fileName: "x.mp4", mimeType: "video/mp4", sizeBytes: 99999, head: MP4_HEAD, limits: LIMITS }), /vượt quá dung lượng/);
});
test("tệp thực thi đổi tên thành .png bị chặn bởi magic bytes", () => {
  const exe = Buffer.concat([Buffer.from("MZ"), Buffer.alloc(64)]); // PE executable header
  assert.throws(
    () => validateMediaUpload({ fileName: "anh.png", mimeType: "image/png", sizeBytes: exe.length, head: exe, limits: LIMITS }),
    /chữ ký tệp/,
  );
  const script = Buffer.from("<script>alert(1)</script>");
  assert.throws(
    () => validateMediaUpload({ fileName: "anh.jpg", mimeType: "image/jpeg", sizeBytes: script.length, head: script, limits: LIMITS }),
    /chữ ký tệp/,
  );
});
test("giới hạn mặc định ảnh 10MB video 200MB, cấu hình được qua env", () => {
  const d = mediaLimitsFromEnv({});
  assert.equal(d.maxImageBytes, 10 * 1024 * 1024);
  assert.equal(d.maxVideoBytes, 200 * 1024 * 1024);
  assert.equal(mediaLimitsFromEnv({ MEDIA_MAX_IMAGE_MB: "5" }).maxImageBytes, 5 * 1024 * 1024);
});
test("tên tệp được làm sạch chống path traversal", () => {
  assert.equal(sanitizeFileName("../../etc/passwd.png"), "passwd.png");
  assert.ok(!sanitizeFileName("a/b\\c d.png").includes("/"));
});
test("khoá lưu trữ gắn tổ chức; ký S3 SigV4 có đủ thành phần", () => {
  assert.match(buildStorageKey("org1", "png"), /^org1\/\d{4}\/\d{2}\/[0-9a-f-]+\.png$/);
  const headers = signS3Request({
    method: "PUT", url: new URL("http://minio:9000/bucket/org1/a.png"),
    region: "us-east-1", accessKey: "AK", secretKey: "SK", payloadHash: "abc",
  });
  assert.match(headers.authorization, /^AWS4-HMAC-SHA256 Credential=AK\//);
  assert.ok(headers["x-amz-date"]);
});

// ---------- RBAC ----------
test("RBAC Phase 3: Viewer chỉ xem, Creator soạn/xoá, không ai ngoài vai trò được quản lý media", () => {
  assert.equal(hasPermission("VIEWER", "content:view"), true);
  assert.equal(hasPermission("VIEWER", "content:create"), false);
  assert.equal(hasPermission("VIEWER", "content:delete"), false);
  assert.equal(hasPermission("VIEWER", "media:manage"), false);
  assert.equal(hasPermission("CONTENT_CREATOR", "content:create"), true);
  assert.equal(hasPermission("CONTENT_CREATOR", "content:delete"), true);
  assert.equal(hasPermission("CONTENT_CREATOR", "media:manage"), true);
  assert.equal(hasPermission("MARKETING_MANAGER", "content:schedule"), true);
});

// ---------- service với DB giả: cách ly tổ chức + cảnh báo quyền ----------
function fakeDb() {
  const state = { posts: [], media: [], audit: [] };
  const pages = [
    { id: "page-ok", organizationId: "org1", name: "Page Đủ Quyền", publishCapable: true, status: "CONNECTED", pictureUrl: null, deletedAt: null },
    { id: "page-weak", organizationId: "org1", name: "Page Thiếu Quyền", publishCapable: false, status: "MISSING_PERMISSION", pictureUrl: null, deletedAt: null },
    { id: "page-other", organizationId: "org2", name: "Page Tổ Chức Khác", publishCapable: true, status: "CONNECTED", pictureUrl: null, deletedAt: null },
  ];
  const match = (row, where) => Object.entries(where).every(([k, v]) => {
    if (k === "OR") return v.some((cond) => match(row, cond));
    if (v && typeof v === "object" && "in" in v) return v.in.includes(row[k]);
    if (v && typeof v === "object" && "contains" in v) return String(row[k] ?? "").toLowerCase().includes(v.contains.toLowerCase());
    return row[k] === v;
  });
  const db = {
    _state: state,
    campaign: { findFirst: async () => null, findMany: async () => [], create: async ({ data }) => ({ id: "c1", ...data }) },
    facebookPage: { findMany: async ({ where }) => pages.filter((p) => match(p, where)), findFirst: async ({ where }) => pages.find((p) => match(p, where)) ?? null },
    mediaAsset: {
      findMany: async ({ where }) => state.media.filter((m) => match(m, where)),
      findFirst: async ({ where }) => state.media.find((m) => match(m, where)) ?? null,
      count: async ({ where }) => state.media.filter((m) => match(m, where)).length,
      create: async ({ data }) => { const row = { id: "media-" + (state.media.length + 1), createdAt: new Date(), updatedAt: new Date(), deletedAt: null, durationSec: null, ...data }; state.media.push(row); return row; },
      update: async ({ where, data }) => { const row = state.media.find((m) => m.id === where.id); Object.assign(row, data); return row; },
    },
    contentPost: {
      create: async ({ data }) => {
        const row = { id: "post-" + (state.posts.length + 1), createdAt: new Date(), updatedAt: new Date(), deletedAt: null, campaign: null, ...data,
          targets: (data.targets?.create ?? []).map((t, i) => ({ id: "t" + i, ...t, page: pages.find((p) => p.id === t.facebookPageId) })) };
        state.posts.push(row); return row;
      },
      findMany: async ({ where }) => state.posts.filter((p) => match(p, where)),
      findFirst: async ({ where }) => state.posts.find((p) => match(p, where)) ?? null,
      count: async ({ where }) => state.posts.filter((p) => match(p, where)).length,
      update: async ({ where, data }) => { const row = state.posts.find((p) => p.id === where.id); Object.assign(row, data); return row; },
    },
    postPageTarget: { deleteMany: async () => ({ count: 0 }) },
    auditLog: { create: async ({ data }) => { state.audit.push(data); return data; } },
    $transaction: async (fn) => fn(db),
  };
  return db;
}

test("tạo bài đa Page: Page thiếu quyền bị cảnh báo rõ, không im lặng cho qua", async () => {
  const db = fakeDb();
  const { post, warnings } = await createPost(db, {
    organizationId: "org1", userId: "u1",
    input: { body: "Chung", targets: [{ facebookPageId: "page-ok" }, { facebookPageId: "page-weak", customBody: "Riêng" }] },
  });
  assert.equal(post.status, "DRAFT");
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /chưa đủ quyền đăng bài/);
  assert.equal(post.targets[1].effective.body, "Riêng");
  assert.equal(post.targets[0].effective.body, "Chung");
});
test("Page/media của tổ chức khác bị từ chối (cách ly tổ chức)", async () => {
  const db = fakeDb();
  await assert.rejects(
    () => createPost(db, { organizationId: "org1", userId: "u1", input: { body: "x", targets: [{ facebookPageId: "page-other" }] } }),
    /không thuộc tổ chức/,
  );
  await assert.rejects(
    () => createPost(db, { organizationId: "org1", userId: "u1", input: { body: "x", mediaIds: ["media-cua-org-khac"] } }),
    /không thuộc kho media/,
  );
});
test("nhân bản thành bản nháp mới, xoá giờ dự kiến; xoá mềm bản nháp", async () => {
  const db = fakeDb();
  const future = new Date(Date.now() + 3600_000).toISOString();
  const { post } = await createPost(db, {
    organizationId: "org1", userId: "u1",
    input: { title: "Gốc", body: "x", targets: [{ facebookPageId: "page-ok", plannedScheduledAt: future }] },
  });
  assert.equal(post.status, "PLANNED");
  const copy = await duplicatePost(db, { organizationId: "org1", userId: "u1", id: post.id });
  assert.equal(copy.status, "DRAFT");
  assert.equal(copy.targets[0].plannedScheduledAt, null);
  assert.match(copy.title, /bản sao/);
  assert.equal(await duplicatePost(db, { organizationId: "org2", userId: "u9", id: post.id }), null);
  const listed = await listPosts(db, { organizationId: "org2" });
  assert.equal(listed.total, 0); // org khác không thấy bài của org1
  const deleted = await deletePost(db, { organizationId: "org1", userId: "u1", id: copy.id });
  assert.equal(deleted.deleted, true);
});
test("upload media local (dev): lưu file thật, DTO không lộ storageKey, xoá mềm + xoá file", async () => {
  const db = fakeDb();
  const dir = await mkdtemp(path.join(tmpdir(), "asma-media-"));
  const storage = { provider: "local", localDir: dir, s3: null };
  const { media, storageNoticeVi } = await uploadMedia(db, {
    organizationId: "org1", userId: "u1", fileName: "anh dep.png", mimeType: "image/png",
    body: PNG_HEAD, folder: "san-pham", tags: "tet, khuyen-mai", storage,
  });
  assert.match(storageNoticeVi, /phát triển/);
  assert.equal(media.width, 800);
  assert.deepEqual(media.tags, ["tet", "khuyen-mai"]);
  assert.ok(!("storageKey" in media));
  assert.equal(media.downloadPath, "/api/media/" + media.id + "/file");
  const file = await getMediaFile(db, "org1", media.id, storage);
  assert.ok(file.body.equals(PNG_HEAD));
  assert.equal(await getMediaFile(db, "org2", media.id, storage), null); // org khác không tải được
  const stored = db._state.media[0];
  assert.ok((await readFile(path.join(dir, stored.storageKey))).equals(PNG_HEAD));
  await deleteMedia(db, { organizationId: "org1", userId: "u1", id: media.id, storage });
  await assert.rejects(() => readFile(path.join(dir, stored.storageKey)));
  const listed = await listMedia(db, { organizationId: "org1" });
  assert.equal(listed.total, 0);
  assert.ok(!JSON.stringify(mediaToDto(stored)).includes(stored.storageKey));
});
