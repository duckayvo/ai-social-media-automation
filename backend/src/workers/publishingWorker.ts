import { Worker } from "bullmq";
import { Redis } from "ioredis";
import type { PublishJobData } from "../queues/publishingQueue.js";
import { getPrisma } from "../config/prisma.js";
import { executeJob, reconcileQueuedJobs, RetryablePublishError } from "../modules/publishing/publishing.service.js";
import { syncAllOrganizations } from "../modules/analytics/analytics.service.js";
import { scheduleInsightsSync } from "../queues/insightsQueue.js";
import { assertProductionSecrets } from "../config/env.js";
assertProductionSecrets();

// Phase 5 worker: executes scheduled publishing jobs against the real Meta
// Graph API. PostgreSQL is the source of truth — on startup every QUEUED job
// (including overdue ones) is reconciled back into BullMQ with deterministic
// job IDs, so restarts neither lose nor duplicate publishes. Only retryable
// Meta errors (rate limits) are rethrown for BullMQ exponential-backoff retry;
// ambiguous outcomes never auto-repost.
const connection = new Redis(process.env.REDIS_URL ?? "redis://localhost:6379", { maxRetriesPerRequest: null });
// Phase 8: nhịp tim cho /api/health (key hết hạn sau 90 giây).
const HEARTBEAT_KEY = "asma:worker:heartbeat";
const beat = () => { connection.set(HEARTBEAT_KEY, String(Date.now()), "EX", 90).catch(() => undefined); };
beat();
const heartbeatTimer = setInterval(beat, 15000);
heartbeatTimer.unref?.();
connection.on("error", (err) => console.error("[worker] redis error", err.message));

const worker = new Worker<PublishJobData>("publishing", async (job) => {
  const db = await getPrisma();
  const result = await executeJob(db, job.data.jobId);
  console.log("[worker] job", job.data.jobId, "->", JSON.stringify(result).slice(0, 200));
  return result;
}, { connection, concurrency: Number(process.env.PUBLISH_WORKER_CONCURRENCY ?? 5) });

// Phase 6: repeatable Meta insights sync (interval via INSIGHTS_SYNC_INTERVAL_HOURS).
const insightsWorker = new Worker("insights-sync", async () => {
  const db = await getPrisma();
  const result = await syncAllOrganizations(db);
  console.log("[worker] insights sync:", JSON.stringify(result));
  return result;
}, { connection, concurrency: 1 });
insightsWorker.on("failed", (_job, err) =>
  console.error("[worker] insights sync failed", err.message));

worker.on("ready", async () => {
  console.log("[worker] BullMQ publishing worker ready (Phase 5)");
  try {
    const scheduled = await scheduleInsightsSync();
    console.log("[worker]", scheduled.messageVi);
  } catch (err) {
    console.error("[worker] insights schedule failed (manual sync still works):",
      err instanceof Error ? err.message : "unknown");
  }
  try {
    const db = await getPrisma();
    const summary = await reconcileQueuedJobs(db);
    console.log("[worker] reconcile:", JSON.stringify(summary));
  } catch (err) {
    console.error("[worker] reconcile failed (jobs remain safe in PostgreSQL):",
      err instanceof Error ? err.message : "unknown");
  }
});
worker.on("failed", (job, err) => {
  const retryable = err instanceof RetryablePublishError;
  console.error("[worker] job failed", job?.id, retryable ? "(sẽ tự thử lại)" : "(không tự thử lại)", err.message);
});
process.on("SIGTERM", async () => { clearInterval(heartbeatTimer); await worker.close(); await insightsWorker.close(); process.exit(0); });
