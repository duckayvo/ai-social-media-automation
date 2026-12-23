import { Queue } from "bullmq";
import { Redis } from "ioredis";
import { PUBLISH_JOB_OPTIONS, idempotencyKey } from "../utils/scheduler.js";
// Phase 5: real delayed publishing jobs. PostgreSQL (publishing_jobs) is the
// source of truth; Redis/BullMQ only triggers execution, so a restart can
// reconcile queued rows back into Redis. Deterministic BullMQ jobId =
// idempotency key, so enqueueing the same slot twice is a no-op.
export interface PublishJobData {
  jobId: string; // publishing_jobs.id
  scheduleId: string | null;
  postId: string;
  targetId: string; // post_page_targets.id
  pageId: string; // facebook_pages.id (internal)
  organizationId: string;
  scheduledAt: string;
  timezone: string;
  idempotencyKey: string;
}
let queue: Queue<PublishJobData> | null = null;
let connection: Redis | null = null;
export function getPublishingQueue(): Queue<PublishJobData> {
  if (!queue) {
    connection = new Redis(process.env.REDIS_URL ?? "redis://localhost:6379", {
      maxRetriesPerRequest: null, enableReadyCheck: false,
      connectTimeout: 3000, retryStrategy: (times) => Math.min(times * 200, 2000),
    });
    connection.on("error", () => undefined); // surfaced via enqueue/health results, not crashes
    queue = new Queue<PublishJobData>("publishing", { connection });
  }
  return queue;
}
export interface QueueAdapter {
  enqueue(data: PublishJobData, delayMs: number): Promise<void>;
  remove(jobId: string): Promise<void>;
  health(): Promise<{ ok: boolean; messageVi: string }>;
}
export const bullQueueAdapter: QueueAdapter = {
  async enqueue(data, delayMs) {
    const attempts = Number(process.env.PUBLISH_MAX_ATTEMPTS ?? PUBLISH_JOB_OPTIONS.attempts);
    await getPublishingQueue().add("publish-post", data, {
      ...PUBLISH_JOB_OPTIONS,
      attempts: Number.isInteger(attempts) && attempts >= 1 ? attempts : PUBLISH_JOB_OPTIONS.attempts,
      delay: Math.max(0, delayMs),
      jobId: data.idempotencyKey,
    });
  },
  async remove(jobId) {
    const job = await getPublishingQueue().getJob(jobId);
    if (job) await job.remove();
  },
  async health() {
    try {
      const counts = await Promise.race([
        getPublishingQueue().getJobCounts("waiting", "delayed", "active", "failed"),
        new Promise<never>((_, reject) => setTimeout(() => reject(new Error("timeout")), 2500)),
      ]);
      return {
        ok: true,
        messageVi: "Hàng đợi Redis/BullMQ đang hoạt động (chờ: " + (counts.waiting ?? 0) +
          ", hẹn giờ: " + (counts.delayed ?? 0) + ", đang xử lý: " + (counts.active ?? 0) +
          ", thất bại: " + (counts.failed ?? 0) + ").",
      };
    } catch {
      return { ok: false, messageVi: "Không kết nối được Redis/BullMQ. Lịch vẫn lưu trong cơ sở dữ liệu và sẽ được nạp lại khi worker khởi động." };
    }
  },
};
/** Bản Windows: không Redis — job nằm trong SQLite, scheduler trong tiến
 *  trình backend quét DB và đăng khi đến hạn (desktopScheduler). Enqueue là
 *  no-op vì DB đã là nguồn sự thật. */
export const desktopQueueAdapter: QueueAdapter = {
  async enqueue() { /* DB truth; desktop scheduler polls */ },
  async remove() { /* trạng thái job trong DB đã huỷ */ },
  async health() {
    return { ok: true, messageVi: "Bản Windows: lịch đăng chạy ngay trong app (không cần Redis). Đóng cửa sổ app vẫn chạy nền ở khay hệ thống; tắt máy thì bài đăng bù khi mở app." };
  },
};
export function getQueueAdapter(env: NodeJS.ProcessEnv = process.env): QueueAdapter {
  return (env.DESKTOP_MODE ?? "").trim().toLowerCase() === "true" ? desktopQueueAdapter : bullQueueAdapter;
}

/** Legacy Phase 1 helper kept for compatibility; Phase 5 service uses the adapter. */
export async function enqueuePublishJob(input: Omit<PublishJobData, "idempotencyKey" | "jobId" | "scheduleId" | "targetId">): Promise<string> {
  const key = idempotencyKey(input.postId, input.pageId, input.scheduledAt);
  const delay = Math.max(0, new Date(input.scheduledAt).getTime() - Date.now());
  await bullQueueAdapter.enqueue(
    { ...input, jobId: key, scheduleId: null, targetId: "", idempotencyKey: key }, delay);
  return key;
}
