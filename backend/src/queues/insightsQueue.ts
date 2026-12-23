import { Queue } from "bullmq";
import { Redis } from "ioredis";
// Phase 6: scheduled Meta insights sync. A BullMQ repeatable job triggers
// syncAllOrganizations in the worker; interval configurable via
// INSIGHTS_SYNC_INTERVAL_HOURS (default 6; 0 = tắt đồng bộ tự động, chỉ đồng
// bộ thủ công bằng nút trên giao diện). Manual sync never depends on Redis.
export function insightsSyncIntervalMs(env: NodeJS.ProcessEnv = process.env): number {
  const hours = Number(env.INSIGHTS_SYNC_INTERVAL_HOURS ?? 6);
  if (!Number.isFinite(hours) || hours <= 0) return 0;
  return Math.round(hours * 3600 * 1000);
}

let queue: Queue | null = null;
export function getInsightsQueue(): Queue {
  if (!queue) {
    const connection = new Redis(process.env.REDIS_URL ?? "redis://localhost:6379", {
      maxRetriesPerRequest: null, enableReadyCheck: false,
      connectTimeout: 3000, retryStrategy: (times) => Math.min(times * 200, 2000),
    });
    connection.on("error", () => undefined);
    queue = new Queue("insights-sync", { connection });
  }
  return queue;
}

/** Register (or refresh) the repeatable sync job. Deterministic jobId keeps
 *  restarts from stacking duplicate schedules. */
export async function scheduleInsightsSync(): Promise<{ scheduled: boolean; messageVi: string }> {
  const every = insightsSyncIntervalMs();
  if (!every) {
    return { scheduled: false, messageVi: "Đồng bộ số liệu tự động đang tắt (INSIGHTS_SYNC_INTERVAL_HOURS=0); dùng nút Đồng bộ thủ công." };
  }
  await getInsightsQueue().add("sync-insights", {}, {
    repeat: { every }, jobId: "insights-sync-repeatable",
    removeOnComplete: 20, removeOnFail: 50,
  });
  return { scheduled: true, messageVi: "Đã hẹn đồng bộ số liệu Meta mỗi " + (every / 3600000) + " giờ." };
}
