// Phase 6 — analytics pure logic (unit-tested).
// Absolute rule: a metric Meta did not return is null + an explicit Vietnamese
// unavailable label — never zero-filled, never estimated.
import { ValidationError } from "../posts/postValidation.js";

export const UNAVAILABLE_VI = "Chưa có dữ liệu — thiếu quyền/kết nối";
export const NO_SNAPSHOT_VI = "Chưa có dữ liệu — chưa đồng bộ số liệu từ Meta";

export interface TargetRow {
  status: string;
  publishedAt?: Date | string | null;
  updatedAt?: Date | string | null;
  createdAt?: Date | string | null;
  pageId: string; // internal facebook_pages.id
  pageName: string;
  category: string | null;
  categoryLabel: string | null;
  campaignId: string | null;
  campaignName: string | null;
  facebookPostId: string | null;
}

export interface DateRange { from: Date; to: Date }

/** Default: last 30 days. `to` is inclusive (end of that instant). */
export function parseDateRange(
  query: { from?: string; to?: string }, now: Date = new Date(),
): DateRange {
  const to = query.to ? new Date(query.to) : now;
  const from = query.from ? new Date(query.from) : new Date(to.getTime() - 30 * 24 * 3600 * 1000);
  if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime())) {
    throw new ValidationError("Khoảng ngày lọc không hợp lệ");
  }
  if (from.getTime() > to.getTime()) throw new ValidationError("Ngày bắt đầu phải trước ngày kết thúc");
  if (to.getTime() - from.getTime() > 366 * 24 * 3600 * 1000) {
    throw new ValidationError("Khoảng ngày lọc tối đa 366 ngày");
  }
  return { from, to };
}

/** The date a target counts toward in reports: publish time when published,
 *  otherwise last update (failure/schedule change), else creation. */
export function activityDate(row: TargetRow): Date | null {
  const raw = row.publishedAt ?? row.updatedAt ?? row.createdAt ?? null;
  if (!raw) return null;
  const d = new Date(raw);
  return Number.isNaN(d.getTime()) ? null : d;
}

export function inRange(row: TargetRow, range: DateRange): boolean {
  const d = activityDate(row);
  return d !== null && d.getTime() >= range.from.getTime() && d.getTime() <= range.to.getTime();
}

export interface Summary {
  total: number; published: number; failed: number; needsReauth: number;
  pending: number; planned: number; draft: number; cancelled: number;
  /** published / (published + failed + needsReauth); null when no attempt yet. */
  successRate: number | null;
  failureRate: number | null;
}

export function summarize(rows: TargetRow[]): Summary {
  const s: Summary = {
    total: rows.length, published: 0, failed: 0, needsReauth: 0,
    pending: 0, planned: 0, draft: 0, cancelled: 0, successRate: null, failureRate: null,
  };
  for (const r of rows) {
    if (r.status === "PUBLISHED") s.published += 1;
    else if (r.status === "FAILED") s.failed += 1;
    else if (r.status === "NEEDS_REAUTH") s.needsReauth += 1;
    else if (r.status === "PENDING_PUBLISH" || r.status === "PROCESSING") s.pending += 1;
    else if (r.status === "PLANNED") s.planned += 1;
    else if (r.status === "CANCELLED") s.cancelled += 1;
    else s.draft += 1;
  }
  const attempts = s.published + s.failed + s.needsReauth;
  if (attempts > 0) {
    s.successRate = Math.round((s.published / attempts) * 1000) / 10;
    s.failureRate = Math.round(((s.failed + s.needsReauth) / attempts) * 1000) / 10;
  }
  return s;
}

export function groupSummaries<T extends { key: string; label: string }>(
  rows: TargetRow[], keyOf: (r: TargetRow) => T,
): Array<T & Summary> {
  const groups = new Map<string, { meta: T; rows: TargetRow[] }>();
  for (const r of rows) {
    const meta = keyOf(r);
    if (!groups.has(meta.key)) groups.set(meta.key, { meta, rows: [] });
    groups.get(meta.key)!.rows.push(r);
  }
  return [...groups.values()]
    .map((g) => ({ ...g.meta, ...summarize(g.rows) }))
    .sort((a, b) => b.published - a.published || b.total - a.total);
}

// ---- Time bucketing in a named timezone (default Asia/Ho_Chi_Minh) ----
export type Granularity = "day" | "week" | "month";
export function parseGranularity(value: string | undefined): Granularity {
  if (value === undefined || value === "day") return "day";
  if (value === "week" || value === "month") return value;
  throw new ValidationError("Đơn vị thời gian chỉ gồm day/week/month");
}

function localParts(date: Date, timeZone: string): { y: number; m: number; d: number } {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone, year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(date);
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? "0");
  return { y: get("year"), m: get("month"), d: get("day") };
}
const pad = (n: number) => String(n).padStart(2, "0");

/** Bucket label in local time: day=YYYY-MM-DD, month=YYYY-MM, week=Monday YYYY-MM-DD. */
export function bucketKey(date: Date, granularity: Granularity, timeZone = "Asia/Ho_Chi_Minh"): string {
  const { y, m, d } = localParts(date, timeZone);
  if (granularity === "month") return y + "-" + pad(m);
  if (granularity === "day") return y + "-" + pad(m) + "-" + pad(d);
  const local = new Date(Date.UTC(y, m - 1, d));
  const dow = (local.getUTCDay() + 6) % 7; // Monday = 0
  local.setUTCDate(local.getUTCDate() - dow);
  return local.getUTCFullYear() + "-" + pad(local.getUTCMonth() + 1) + "-" + pad(local.getUTCDate());
}

export interface TimeBucket extends Summary { bucket: string }
export function buildTimeseries(
  rows: TargetRow[], granularity: Granularity, range: DateRange, timeZone = "Asia/Ho_Chi_Minh",
): TimeBucket[] {
  const byBucket = new Map<string, TargetRow[]>();
  for (const r of rows) {
    const d = activityDate(r);
    if (!d) continue;
    const key = bucketKey(d, granularity, timeZone);
    if (!byBucket.has(key)) byBucket.set(key, []);
    byBucket.get(key)!.push(r);
  }
  // Fill empty buckets across the range so gaps are visible as real zeros
  // (these are counts from our own DB, so zero is a fact, not a fabrication).
  const keys: string[] = [];
  const cursor = new Date(range.from);
  const stepMs = granularity === "month" ? 28 * 24 * 3600 * 1000
    : granularity === "week" ? 7 * 24 * 3600 * 1000 : 24 * 3600 * 1000;
  let guard = 0;
  while (cursor.getTime() <= range.to.getTime() && guard < 400) {
    const key = bucketKey(cursor, granularity, timeZone);
    if (!keys.includes(key)) keys.push(key);
    cursor.setTime(cursor.getTime() + stepMs);
    guard += 1;
  }
  const endKey = bucketKey(range.to, granularity, timeZone);
  if (!keys.includes(endKey)) keys.push(endKey);
  return keys.sort().map((bucket) => ({ bucket, ...summarize(byBucket.get(bucket) ?? []) }));
}

// ---- Meta response parsing: absent metric => null, never 0 ----
function numOrNull(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}
export interface Engagement { reactions: number | null; comments: number | null; shares: number | null }
export function parseEngagement(body: unknown): Engagement {
  const b = (body ?? {}) as Record<string, any>;
  return {
    reactions: numOrNull(b.reactions?.summary?.total_count),
    comments: numOrNull(b.comments?.summary?.total_count),
    shares: numOrNull(b.shares?.count),
  };
}
/** One insights metric response: {data:[{name, values:[{value}]}]}. */
export function parseInsightsMetric(body: unknown, metric: string): number | null {
  const data = (body as { data?: Array<Record<string, any>> } | null)?.data;
  if (!Array.isArray(data)) return null;
  const row = data.find((d) => d?.name === metric) ?? data[0];
  const values = row?.values;
  if (!Array.isArray(values) || !values.length) return null;
  return numOrNull(values[values.length - 1]?.value);
}

export interface SnapshotLike {
  facebookPostId: string | null;
  reactions: number | null; comments: number | null; shares: number | null;
  impressions: number | null; reach: number | null; engagedUsers?: number | null;
  fetchedAt?: Date | string | null; createdAt?: Date | string | null;
}
/** Latest snapshot per Facebook post id (by fetchedAt, else createdAt). */
export function latestSnapshotsByPost<T extends SnapshotLike>(snapshots: T[]): Map<string, T> {
  const map = new Map<string, T>();
  for (const s of snapshots) {
    if (!s.facebookPostId) continue;
    const t = new Date(s.fetchedAt ?? s.createdAt ?? 0).getTime();
    const prev = map.get(s.facebookPostId);
    const prevT = prev ? new Date(prev.fetchedAt ?? prev.createdAt ?? 0).getTime() : -1;
    if (!prev || t >= prevT) map.set(s.facebookPostId, s);
  }
  return map;
}
export function engagementTotal(s: SnapshotLike | null | undefined): number | null {
  if (!s) return null;
  const parts = [s.reactions, s.comments, s.shares].filter((v): v is number => v !== null && v !== undefined);
  return parts.length ? parts.reduce((a, b) => a + b, 0) : null;
}

// ---- CSV (UTF-8 BOM so Excel shows Vietnamese correctly) ----
export function csvCell(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return '"' + UNAVAILABLE_VI + '"';
  let text = String(value);
  if (/^[=+\-@\t\r]/.test(text)) text = "'" + text; // chống CSV formula injection khi mở bằng Excel
  return '"' + text.replace(/"/g, '""') + '"';
}
export function buildCsv(headers: string[], rows: Array<Array<string | number | null | undefined>>): string {
  const lines = [headers.map(csvCell).join(","), ...rows.map((r) => r.map(csvCell).join(","))];
  return "\uFEFF" + lines.join("\r\n") + "\r\n";
}
