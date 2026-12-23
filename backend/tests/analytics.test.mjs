// Phase 6 tests. MOCK Meta insights responses live ONLY in this test file;
// production code never fabricates metrics — unavailable stays null.
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import {
  summarize, groupSummaries, bucketKey, buildTimeseries, parseDateRange,
  parseEngagement, parseInsightsMetric, latestSnapshotsByPost, engagementTotal,
  buildCsv, csvCell, UNAVAILABLE_VI,
} from "../src/modules/analytics/analyticsLogic.ts";
import { MetaInsightsClient } from "../src/modules/analytics/metaInsights.ts";
import {
  getOverview, getPageComparison, getCategoryComparison, getTopPosts,
  exportAnalyticsCsv, syncInsights,
} from "../src/modules/analytics/analytics.service.ts";
import {
  listNotifications, markNotificationRead, markAllNotificationsRead, listActivityLogs,
} from "../src/modules/notifications/notifications.service.ts";
import { encryptToken } from "../src/utils/encryption.ts";
import { hasPermission } from "../src/utils/rbac.ts";
import { getFacebookScopes } from "../src/modules/facebook/metaConfig.ts";
import { insightsSyncIntervalMs } from "../src/queues/insightsQueue.ts";
import { MetaApiError } from "../src/modules/facebook/metaErrors.ts";

const KEY = randomBytes(32);
let seq = 0;
const id = (p) => p + (++seq);

function match(row, where = {}) {
  return Object.entries(where).every(([k, v]) => {
    if (k === "OR") return v.some((sub) => match(row, sub));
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
    async findMany({ where, take, skip, orderBy } = {}) {
      let found = rows.filter((r) => match(r, where));
      if (orderBy?.createdAt === "desc") found = [...found].sort((a, b) => b.createdAt - a.createdAt);
      if (skip) found = found.slice(skip);
      return take ? found.slice(0, take) : found;
    },
    async create({ data }) { const row = { id: id("row"), createdAt: new Date(), ...data }; rows.push(row); return row; },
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

const NOW = new Date("2026-12-23T05:00:00Z"); // 12:00 Asia/Ho_Chi_Minh
function makeDb() {
  const page1 = { id: "page1", organizationId: "org1", pageId: "111", name: "Page Một",
    pictureUrl: null, status: "CONNECTED", publishCapable: true, deletedAt: null,
    permissions: ["pages_manage_posts", "read_insights"],
    token: { ciphertext: encryptToken("page-token-1", KEY), revokedAt: null } };
  const page2 = { id: "page2", organizationId: "org1", pageId: "222", name: "Page Hai",
    pictureUrl: null, status: "CONNECTED", publishCapable: true, deletedAt: null,
    permissions: ["pages_manage_posts"], token: null };
  const otherPage = { id: "pageX", organizationId: "org2", pageId: "999", name: "Page Tổ Chức Khác",
    status: "CONNECTED", deletedAt: null, permissions: [], token: null };
  const posts = [
    { id: "post1", organizationId: "org1", campaignId: "camp1", title: "Bài 1", body: "Nội dung 1",
      category: "sales", status: "PUBLISHED", deletedAt: null, createdAt: NOW },
    { id: "post2", organizationId: "org1", campaignId: null, title: "Bài 2", body: "Nội dung 2",
      category: "branding", status: "FAILED", deletedAt: null, createdAt: NOW },
    { id: "postX", organizationId: "org2", campaignId: null, title: "Bài org2", body: "x",
      category: "sales", status: "PUBLISHED", deletedAt: null, createdAt: NOW },
  ];
  const targets = [
    { id: "t1", postId: "post1", facebookPageId: "page1", status: "PUBLISHED",
      facebookPostId: "111_1001", publishedAt: new Date("2026-12-22T03:00:00Z"),
      createdAt: NOW, updatedAt: NOW, customBody: null },
    { id: "t2", postId: "post1", facebookPageId: "page2", status: "FAILED",
      facebookPostId: null, publishedAt: null, createdAt: NOW, updatedAt: NOW, customBody: null },
    { id: "t3", postId: "post2", facebookPageId: "page1", status: "PENDING_PUBLISH",
      facebookPostId: null, publishedAt: null, createdAt: NOW, updatedAt: NOW, customBody: null },
    { id: "tX", postId: "postX", facebookPageId: "pageX", status: "PUBLISHED",
      facebookPostId: "999_1", publishedAt: NOW, createdAt: NOW, updatedAt: NOW, customBody: null },
  ];
  const db = {
    contentPost: model(posts),
    postPageTarget: model(targets),
    facebookPage: model([page1, page2, otherPage]),
    campaign: model([{ id: "camp1", organizationId: "org1", name: "Chiến dịch Tết", deletedAt: null }]),
    analyticsSnapshot: model([]),
    publishingSchedule: model([
      { id: "s1", organizationId: "org1", status: "PENDING", isPaused: false },
      { id: "s2", organizationId: "org1", status: "PENDING", isPaused: true },
    ]),
    publishingJob: model([{ id: "j1", organizationId: "org1", status: "FAILED" }]),
    notification: model([
      { id: "n1", organizationId: "org1", userId: null, type: "POST_PUBLISHED",
        titleVi: "Đã đăng", bodyVi: null, isRead: false, createdAt: NOW },
      { id: "n2", organizationId: "org1", userId: "user2", type: "SYSTEM",
        titleVi: "Riêng user2", bodyVi: null, isRead: false, createdAt: NOW },
      { id: "n3", organizationId: "org2", userId: null, type: "SYSTEM",
        titleVi: "Org khác", bodyVi: null, isRead: false, createdAt: NOW },
    ]),
    auditLog: model([
      { id: "a1", organizationId: "org1", userId: "user1", facebookPageId: "page1",
        action: "publishing.publish", status: "SUCCESS", details: {}, createdAt: NOW },
      { id: "a2", organizationId: "org1", userId: "user1", facebookPageId: null,
        action: "analytics.sync", status: "FAILED", details: { messageVi: "Thiếu quyền" }, createdAt: NOW },
      { id: "a3", organizationId: "org2", userId: "user9", facebookPageId: null,
        action: "auth.login", status: "SUCCESS", details: {}, createdAt: NOW },
    ]),
    user: model([{ id: "user1", fullName: "Minh Đức", email: "duc@example.com" }]),
    organization: model([{ id: "org1", deletedAt: null }]),
  };
  return { db, page1, page2 };
}
const RANGE = { from: "2026-12-01T00:00:00Z", to: "2026-12-31T23:59:59Z" };

test("summarize: counts + rates, null rate when no attempt", () => {
  const rows = [
    { status: "PUBLISHED" }, { status: "PUBLISHED" }, { status: "PUBLISHED" },
    { status: "FAILED" }, { status: "PENDING_PUBLISH" }, { status: "DRAFT" },
  ];
  const s = summarize(rows);
  assert.equal(s.published, 3); assert.equal(s.failed, 1); assert.equal(s.pending, 1);
  assert.equal(s.successRate, 75); assert.equal(s.failureRate, 25);
  assert.equal(summarize([{ status: "DRAFT" }]).successRate, null);
});

test("bucketKey: Asia/Ho_Chi_Minh day/week/month boundaries", () => {
  // 2026-12-22T18:30Z = 2026-12-23 01:30 in Vietnam.
  const d = new Date("2026-12-22T18:30:00Z");
  assert.equal(bucketKey(d, "day"), "2026-12-23");
  assert.equal(bucketKey(d, "month"), "2026-12");
  // 2026-12-23 is Wednesday -> Monday 2026-12-21.
  assert.equal(bucketKey(d, "week"), "2026-12-21");
});

test("buildTimeseries fills empty day buckets with real zero counts", () => {
  const range = parseDateRange({ from: "2026-12-21T00:00:00Z", to: "2026-12-23T00:00:00Z" }, NOW);
  const rows = [{ status: "PUBLISHED", publishedAt: new Date("2026-12-22T03:00:00Z"),
    pageId: "p", pageName: "P", category: null, categoryLabel: null,
    campaignId: null, campaignName: null, facebookPostId: "1" }];
  const buckets = buildTimeseries(rows, "day", range);
  assert.ok(buckets.length >= 3);
  assert.equal(buckets.find((b) => b.bucket === "2026-12-22").published, 1);
  assert.equal(buckets.find((b) => b.bucket === "2026-12-21").published, 0);
});

test("parseDateRange validates order and defaults to 30 days", () => {
  assert.throws(() => parseDateRange({ from: "2026-12-31", to: "2026-12-01" }, NOW), /trước/);
  const r = parseDateRange({}, NOW);
  assert.equal(Math.round((r.to - r.from) / 86400000), 30);
});

test("parseEngagement: absent fields are null, present zero stays zero", () => {
  assert.deepEqual(parseEngagement({ reactions: { summary: { total_count: 0 } }, shares: { count: 5 } }),
    { reactions: 0, comments: null, shares: 5 });
  assert.deepEqual(parseEngagement({}), { reactions: null, comments: null, shares: null });
});

test("parseInsightsMetric: value, missing metric, empty data", () => {
  const body = { data: [{ name: "post_impressions", values: [{ value: 100 }, { value: 250 }] }] };
  assert.equal(parseInsightsMetric(body, "post_impressions"), 250);
  assert.equal(parseInsightsMetric({ data: [] }, "post_impressions"), null);
  assert.equal(parseInsightsMetric(null, "post_impressions"), null);
});

test("latestSnapshotsByPost + engagementTotal null handling", () => {
  const snaps = [
    { facebookPostId: "1", reactions: 1, comments: null, shares: null, impressions: null, reach: null,
      fetchedAt: new Date("2026-12-22T00:00:00Z") },
    { facebookPostId: "1", reactions: 10, comments: 2, shares: null, impressions: 500, reach: 300,
      fetchedAt: new Date("2026-12-23T00:00:00Z") },
  ];
  const latest = latestSnapshotsByPost(snaps);
  assert.equal(latest.get("1").reactions, 10);
  assert.equal(engagementTotal(latest.get("1")), 12);
  assert.equal(engagementTotal(null), null);
  assert.equal(engagementTotal({ reactions: null, comments: null, shares: null }), null);
});

test("CSV: BOM, quoting, escaping, unavailable label for null", () => {
  const csv = buildCsv(["Tên", "Số"], [["Page \"Một\", Tết", 5], ["Page Hai", null]]);
  assert.ok(csv.startsWith("\uFEFF"));
  assert.ok(csv.includes('"Page ""Một"", Tết","5"'));
  assert.ok(csv.includes('"' + UNAVAILABLE_VI + '"'));
  assert.equal(csvCell("a\r\nb"), '"a\r\nb"');
});

test("MOCK Meta insights client: engagement + per-metric deprecation isolation", async () => {
  const calls = [];
  const mockFetch = async (url, init) => {
    calls.push({ url: String(url), auth: init.headers.Authorization });
    const u = new URL(String(url));
    if (u.pathname.endsWith("/insights")) {
      const metric = u.searchParams.get("metric");
      if (metric === "post_engaged_users") {
        return { ok: false, status: 400, json: async () => ({ error: { code: 100, message: "metric deprecated" } }) };
      }
      return { ok: true, status: 200, json: async () => ({ data: [{ name: metric, values: [{ value: 123 }] }] }) };
    }
    return { ok: true, status: 200, json: async () => ({
      reactions: { summary: { total_count: 7 } }, comments: { summary: { total_count: 3 } },
      shares: { count: 1 } }) };
  };
  const client = new MetaInsightsClient("v21.0", mockFetch);
  assert.deepEqual(await client.fetchPostEngagement("111_1001", "tok"),
    { reactions: 7, comments: 3, shares: 1 });
  assert.equal((await client.fetchPostInsightMetric("111_1001", "tok", "post_impressions")).value, 123);
  const deprecated = await client.fetchPostInsightMetric("111_1001", "tok", "post_engaged_users");
  assert.equal(deprecated.value, null);
  assert.ok(deprecated.unavailableReasonVi.length > 0);
  assert.ok(calls.every((c) => c.auth === "Bearer tok" && !c.url.includes("tok")));
});

test("overview: internal counts org-scoped, engagement unavailable before sync", async () => {
  const { db } = makeDb();
  const ov = await getOverview(db, "org1", RANGE);
  assert.equal(ov.published, 1); // org2 published post excluded
  assert.equal(ov.failed, 1);
  assert.equal(ov.pending, 1);
  assert.equal(ov.successRate, 50);
  assert.equal(ov.scheduledPending, 1);
  assert.equal(ov.failedJobs, 1);
  assert.equal(ov.engagement.status, "unavailable");
  assert.equal(ov.engagement.reactions, null); // never zero-filled
  assert.match(ov.engagement.messageVi, /Chưa có dữ liệu/);
});

test("page comparison: per-page counts + honest insights status", async () => {
  const { db } = makeDb();
  const pages = await getPageComparison(db, "org1", RANGE);
  assert.equal(pages.length, 2);
  const p1 = pages.find((p) => p.pageId === "page1");
  const p2 = pages.find((p) => p.pageId === "page2");
  assert.equal(p1.published, 1); assert.equal(p1.reactions, null);
  assert.match(p1.insightsMessageVi, /chưa đồng bộ/);
  assert.match(p2.insightsMessageVi, /chưa kết nối token/);
});

test("category comparison lists all 12 categories", async () => {
  const { db } = makeDb();
  const cats = await getCategoryComparison(db, "org1", RANGE);
  assert.equal(cats.length, 12);
  assert.equal(cats.find((c) => c.key === "sales").published, 1);
  assert.equal(cats.find((c) => c.key === "promotion").published, 0);
});

test("MOCK sync: stores snapshot, missing read_insights stays unavailable per metric", async () => {
  const { db } = makeDb();
  const mockClient = {
    async fetchPostEngagement() { return { reactions: 7, comments: 3, shares: 1 }; },
    async fetchPostInsightMetric(_id, _tok, metric) {
      if (metric === "post_engaged_users") return { value: null, unavailableReasonVi: "Meta không trả số liệu" };
      return { value: metric === "post_impressions" ? 1000 : 800, unavailableReasonVi: null };
    },
    async fetchPageInsightMetric() { return { value: 5000, unavailableReasonVi: null }; },
  };
  const result = await syncInsights(db, { organizationId: "org1", userId: "user1" },
    { client: () => mockClient, encryptionKey: () => KEY, now: () => NOW });
  assert.equal(result.status, "synced");
  assert.equal(result.syncedPosts, 1);
  assert.equal(result.syncedPages, 1); // only page1 has read_insights
  const snap = db.analyticsSnapshot.rows.find((s) => s.facebookPostId === "111_1001");
  assert.equal(snap.reactions, 7); assert.equal(snap.impressions, 1000);
  assert.equal(snap.reach, 800); assert.equal(snap.engagedUsers, null);
  assert.ok(snap.raw.metricUnavailable.post_engaged_users);
  const ov = await getOverview(db, "org1", RANGE);
  assert.equal(ov.engagement.reactions, 7);
  assert.equal(ov.engagement.status, "available");
  const top = await getTopPosts(db, "org1", RANGE);
  assert.equal(top[0].engagement, 11);
  assert.equal(top[0].metricsStatus, "available");
});

test("sync without Meta config: honest not_configured, nothing fabricated", async () => {
  const { db } = makeDb();
  const result = await syncInsights(db, { organizationId: "org1", userId: "user1" },
    { client: () => null, encryptionKey: () => KEY, now: () => NOW });
  assert.equal(result.status, "not_configured");
  assert.match(result.messageVi, /Chưa cấu hình Meta App/);
  assert.equal(db.analyticsSnapshot.rows.length, 0);
});

test("MOCK sync token expired: page marked, notification created, unavailable listed", async () => {
  const { db, page1 } = makeDb();
  const mockClient = {
    async fetchPostEngagement() { throw new MetaApiError({ code: 190 }); },
    async fetchPostInsightMetric() { return { value: null, unavailableReasonVi: "x" }; },
    async fetchPageInsightMetric() { return { value: null, unavailableReasonVi: "x" }; },
  };
  const result = await syncInsights(db, { organizationId: "org1", userId: "user1" },
    { client: () => mockClient, encryptionKey: () => KEY, now: () => NOW });
  assert.equal(result.syncedPosts, 0);
  assert.equal(page1.status, "TOKEN_EXPIRED");
  assert.ok(db.notification.rows.some((n) => n.type === "TOKEN_EXPIRED"));
  assert.equal(result.unavailable.length, 1);
});

test("CSV export contains BOM and unavailable labels, org-scoped", async () => {
  const { db } = makeDb();
  const csv = await exportAnalyticsCsv(db, "org1", RANGE);
  assert.ok(csv.startsWith("\uFEFF"));
  assert.ok(csv.includes("Page Một"));
  assert.ok(!csv.includes("Page Tổ Chức Khác"));
  assert.ok(csv.includes(UNAVAILABLE_VI));
});

test("notifications: visibility org+own, mark read flow, org isolation", async () => {
  const { db } = makeDb();
  const list = await listNotifications(db, { organizationId: "org1", userId: "user1" });
  assert.equal(list.notifications.length, 1); // org notice only, not user2's, not org2's
  assert.equal(list.unreadCount, 1);
  assert.equal(await markNotificationRead(db, { organizationId: "org1", userId: "user1", id: "n2" }), false);
  assert.equal(await markNotificationRead(db, { organizationId: "org1", userId: "user1", id: "n1" }), true);
  const after = await listNotifications(db, { organizationId: "org1", userId: "user1" });
  assert.equal(after.unreadCount, 0);
  assert.equal(await markAllNotificationsRead(db, { organizationId: "org1", userId: "user2" }), 1);
});

test("activity log: org-scoped, joins user/page, status filter, pagination", async () => {
  const { db } = makeDb();
  const all = await listActivityLogs(db, { organizationId: "org1" });
  assert.equal(all.total, 2);
  const pub = all.logs.find((l) => l.action === "publishing.publish");
  assert.equal(pub.userName, "Minh Đức");
  assert.equal(pub.pageName, "Page Một");
  const failed = await listActivityLogs(db, { organizationId: "org1", status: "FAILED" });
  assert.equal(failed.total, 1);
  assert.equal(failed.logs[0].errorVi, "Thiếu quyền");
});

test("RBAC: analytics:view all roles; sync needs facebook:manage", () => {
  for (const role of ["SUPER_ADMIN", "ADMIN", "MARKETING_MANAGER", "CONTENT_CREATOR", "VIEWER"]) {
    assert.equal(hasPermission(role, "analytics:view"), true, role);
  }
  assert.equal(hasPermission("MARKETING_MANAGER", "facebook:manage"), true);
  assert.equal(hasPermission("CONTENT_CREATOR", "facebook:manage"), false);
  assert.equal(hasPermission("VIEWER", "facebook:manage"), false);
});

test("read_insights scope is opt-in and does not break existing OAuth scopes", () => {
  assert.deepEqual(getFacebookScopes({}),
    ["pages_show_list", "pages_read_engagement", "pages_manage_posts"]);
  assert.ok(getFacebookScopes({ META_INCLUDE_READ_INSIGHTS: "true" }).includes("read_insights"));
});

test("insights sync interval config", () => {
  assert.equal(insightsSyncIntervalMs({}), 6 * 3600000);
  assert.equal(insightsSyncIntervalMs({ INSIGHTS_SYNC_INTERVAL_HOURS: "0" }), 0);
  assert.equal(insightsSyncIntervalMs({ INSIGHTS_SYNC_INTERVAL_HOURS: "12" }), 12 * 3600000);
});

test("groupSummaries sorts by published desc", () => {
  const rows = [
    { status: "PUBLISHED", pageId: "a", pageName: "A", category: null, categoryLabel: null,
      campaignId: null, campaignName: null, facebookPostId: "1" },
    { status: "FAILED", pageId: "b", pageName: "B", category: null, categoryLabel: null,
      campaignId: null, campaignName: null, facebookPostId: null },
  ];
  const groups = groupSummaries(rows, (r) => ({ key: r.pageId, label: r.pageName }));
  assert.equal(groups[0].key, "a");
});
