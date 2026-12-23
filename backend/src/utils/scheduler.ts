import { createHash } from "node:crypto";
export const DEFAULT_TIMEZONE = "Asia/Ho_Chi_Minh";
// Deterministic idempotency key: same post+page+scheduled instant => same key => BullMQ/DB dedupe.
export function idempotencyKey(postId: string, pageId: string, scheduledAtISO: string): string {
  const instant = new Date(scheduledAtISO);
  if (Number.isNaN(instant.getTime())) throw new Error("Thời gian lên lịch không hợp lệ");
  return createHash("sha256").update(postId + "|" + pageId + "|" + instant.toISOString()).digest("hex");
}
// Exponential backoff with cap; attempt starts at 1. Deterministic (no jitter) so it is unit-testable;
// BullMQ job options below add the queue-level retry policy.
export function backoffDelayMs(attempt: number, baseMs = 30000, capMs = 30 * 60 * 1000): number {
  if (!Number.isInteger(attempt) || attempt < 1) throw new Error("attempt phải là số nguyên >= 1");
  return Math.min(capMs, baseMs * 2 ** (attempt - 1));
}
export const PUBLISH_JOB_OPTIONS = {
  attempts: 5,
  backoff: { type: "exponential", delay: 30000 },
  removeOnComplete: { count: 1000 },
  removeOnFail: { count: 5000 },
} as const;
export function isValidTimezone(tz: string): boolean {
  try { Intl.DateTimeFormat("vi-VN", { timeZone: tz }); return true; } catch { return false; }
}
