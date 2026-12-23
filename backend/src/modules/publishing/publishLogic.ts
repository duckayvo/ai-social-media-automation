// Phase 5 — pure publishing/scheduling logic (unit-tested, no I/O).
// Absolute rule: a target is PUBLISHED only when Meta returns a valid ID.
import { ValidationError } from "../posts/postValidation.js";
import { isValidTimezone } from "../../utils/scheduler.js";

export const RATE_LIMIT_CODES = new Set([4, 17, 32, 613, 80004, 80001, 80002, 80003, 80005, 80006, 80008, 80009, 80014]);

export type PublishKind = "feed" | "photo" | "album" | "video";
export interface MediaKindInfo { id: string; mediaType: string }

/** Decide the Graph API flow from attached media. Mixed video+image is rejected
 *  honestly instead of silently dropping files. */
export function classifyPublish(media: MediaKindInfo[]): PublishKind {
  const videos = media.filter((m) => m.mediaType === "VIDEO");
  const images = media.filter((m) => m.mediaType === "IMAGE");
  if (videos.length > 0 && images.length > 0) {
    throw new ValidationError("Một bài đăng không trộn video với hình ảnh. Hãy tách thành hai bài riêng.");
  }
  if (videos.length > 1) throw new ValidationError("Một bài đăng chỉ chứa một video.");
  if (videos.length === 1) return "video";
  if (images.length === 1) return "photo";
  if (images.length > 1) return "album";
  return "feed";
}

export function validatePublishContent(input: { body: string; linkUrl?: string | null; media: MediaKindInfo[] }): PublishKind {
  const kind = classifyPublish(input.media);
  if (kind === "feed" && !input.body.trim() && !input.linkUrl) {
    throw new ValidationError("Bài viết cần có nội dung chữ hoặc link trước khi đăng.");
  }
  return kind;
}

/** Form fields for POST /{page-id}/feed (text/link, and album via attached_media). */
export function buildFeedParams(input: {
  body: string; linkUrl?: string | null; attachedMediaIds?: string[];
}): Record<string, string> {
  const params: Record<string, string> = {};
  if (input.body.trim()) params.message = input.body;
  if (input.linkUrl) params.link = input.linkUrl;
  (input.attachedMediaIds ?? []).forEach((id, i) => {
    params["attached_media[" + i + "]"] = JSON.stringify({ media_fbid: id });
  });
  return params;
}

/** Caption for a single photo/video post. CTA text has no direct Graph field for
 *  organic Page posts, so it is appended only when the user wrote it — never invented. */
export function buildCaption(body: string, ctaText?: string | null, linkUrl?: string | null): string {
  return [body.trim(), ctaText?.trim(), linkUrl?.trim()].filter(Boolean).join("\n\n");
}

/** Extract a valid Meta object ID. Anything else is NOT a success. */
export function parsePublishId(body: unknown): string | null {
  const data = body as { id?: unknown; post_id?: unknown } | null;
  const candidate = typeof data?.post_id === "string" && data.post_id ? data.post_id
    : typeof data?.id === "string" && data.id ? data.id : null;
  if (!candidate || !/^[0-9]+(_[0-9]+)?$/.test(candidate)) return null;
  return candidate;
}

export interface ClassifiedMetaError {
  targetStatus: "FAILED" | "NEEDS_REAUTH";
  retryable: boolean;
  messageVi: string;
}
export function classifyMetaError(code: number | null, rawMessage?: string): ClassifiedMetaError {
  if (code === 190) return {
    targetStatus: "NEEDS_REAUTH", retryable: false,
    messageVi: "Token Facebook đã hết hạn hoặc bị thu hồi (lỗi Meta 190). Cần kết nối lại Fanpage rồi mới đăng lại được.",
  };
  if (code === 200 || code === 10 || code === 803 || code === 294) return {
    targetStatus: "FAILED", retryable: false,
    messageVi: "Thiếu quyền đăng bài (lỗi Meta " + code + "). Kiểm tra quyền pages_manage_posts và vai trò CREATE_CONTENT trên Fanpage, rồi kết nối lại.",
  };
  if (code !== null && RATE_LIMIT_CODES.has(code)) return {
    targetStatus: "FAILED", retryable: true,
    messageVi: "Meta đang giới hạn tần suất đăng bài (lỗi Meta " + code + "). Hệ thống sẽ tự thử lại sau theo lịch backoff.",
  };
  if (code === 100) return {
    targetStatus: "FAILED", retryable: false,
    messageVi: "Meta từ chối bài đăng do tham số/nội dung không hợp lệ (lỗi Meta 100)" + (rawMessage ? ": " + rawMessage : "") + ".",
  };
  return {
    targetStatus: "FAILED", retryable: false,
    messageVi: "Đăng bài thất bại" + (code !== null ? " (lỗi Meta " + code + ")" : "") + (rawMessage ? ": " + rawMessage : "") + ".",
  };
}

export const AMBIGUOUS_MESSAGE_VI =
  "Không nhận được phản hồi xác nhận từ Meta nên không rõ bài đã đăng hay chưa. " +
  "Hệ thống KHÔNG tự đăng lại để tránh trùng bài — hãy kiểm tra Fanpage, rồi bấm thử lại thủ công nếu bài chưa xuất hiện.";

// --- Timezone: wall-clock local time + IANA zone -> UTC instant ---
function tzOffsetMs(date: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone, hourCycle: "h23",
    year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit",
  }).formatToParts(date);
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? 0);
  const asUtc = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"), get("second"));
  return asUtc - Math.floor(date.getTime() / 1000) * 1000;
}

/** "2027-01-01T09:00" in Asia/Ho_Chi_Minh -> 2027-01-01T02:00:00Z. */
export function zonedLocalToUtc(local: string, timeZone: string): Date {
  if (!isValidTimezone(timeZone)) throw new ValidationError("Múi giờ không hợp lệ: " + timeZone);
  const m = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?$/.exec(local.trim());
  if (!m) throw new ValidationError("Thời gian lên lịch không hợp lệ (cần dạng YYYY-MM-DDTHH:mm)");
  const guess = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] ?? 0));
  let utc = guess - tzOffsetMs(new Date(guess), timeZone);
  utc = guess - tzOffsetMs(new Date(utc), timeZone); // refine across DST boundaries
  return new Date(utc);
}

/** Accept either an ISO instant (with Z/offset) or a wall-clock local time + timezone. */
export function parseScheduleInstant(input: { scheduledAt?: unknown; timezone?: unknown }, now = new Date()): { utc: Date; timezone: string } {
  const timezone = typeof input.timezone === "string" && input.timezone.trim()
    ? input.timezone.trim() : "Asia/Ho_Chi_Minh";
  if (!isValidTimezone(timezone)) throw new ValidationError("Múi giờ không hợp lệ: " + timezone);
  if (typeof input.scheduledAt !== "string" || !input.scheduledAt.trim()) {
    throw new ValidationError("Thiếu thời gian lên lịch đăng bài");
  }
  const raw = input.scheduledAt.trim();
  const utc = /(Z|[+-]\d{2}:?\d{2})$/.test(raw) ? new Date(raw) : zonedLocalToUtc(raw, timezone);
  if (Number.isNaN(utc.getTime())) throw new ValidationError("Thời gian lên lịch không hợp lệ");
  if (utc.getTime() <= now.getTime()) throw new ValidationError("Thời gian lên lịch phải ở tương lai");
  return { utc, timezone };
}

export function scheduleDelayMs(scheduledAt: Date, now = new Date()): number {
  return Math.max(0, scheduledAt.getTime() - now.getTime());
}

// --- Recurring plans: simple daily/weekly rule -> concrete UTC instants ---
export interface RecurrenceRule {
  frequency: "daily" | "weekly";
  interval: number; // every N days / N weeks
  count: number; // total occurrences including the first, max 52
}
export function validateRecurrence(raw: unknown): RecurrenceRule | null {
  if (raw === undefined || raw === null) return null;
  const r = raw as Record<string, unknown>;
  if (r.frequency !== "daily" && r.frequency !== "weekly") {
    throw new ValidationError("Lịch lặp chỉ hỗ trợ hằng ngày (daily) hoặc hằng tuần (weekly)");
  }
  const interval = Number(r.interval ?? 1);
  const count = Number(r.count ?? 1);
  if (!Number.isInteger(interval) || interval < 1 || interval > 30) {
    throw new ValidationError("Khoảng lặp phải là số nguyên từ 1 đến 30");
  }
  if (!Number.isInteger(count) || count < 1 || count > 52) {
    throw new ValidationError("Số lần lặp phải là số nguyên từ 1 đến 52");
  }
  return { frequency: r.frequency, interval, count };
}

/** Expand occurrences keeping the same wall-clock time in the timezone
 *  (adding calendar days to the local date, then converting each to UTC). */
export function expandRecurrence(firstUtc: Date, timezone: string, rule: RecurrenceRule | null): Date[] {
  if (!rule || rule.count === 1) return [firstUtc];
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone, hourCycle: "h23",
    year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit",
  }).formatToParts(firstUtc);
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? 0);
  const stepDays = rule.frequency === "daily" ? rule.interval : rule.interval * 7;
  const out: Date[] = [];
  for (let i = 0; i < rule.count; i++) {
    const d = new Date(Date.UTC(get("year"), get("month") - 1, get("day") + i * stepDays));
    const local = d.toISOString().slice(0, 10) + "T" +
      [get("hour"), get("minute"), get("second")].map((n) => String(n).padStart(2, "0")).join(":");
    out.push(zonedLocalToUtc(local, timezone));
  }
  return out;
}

export function maxPublishAttempts(env: Record<string, string | undefined> = process.env): number {
  const n = Number(env.PUBLISH_MAX_ATTEMPTS ?? 5);
  return Number.isInteger(n) && n >= 1 && n <= 10 ? n : 5;
}
