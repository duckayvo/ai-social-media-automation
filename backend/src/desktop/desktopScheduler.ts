// Scheduler bản Windows: không Redis/BullMQ. Tiến trình backend (chạy nền
// trong khay hệ thống) quét DB mỗi 20 giây, đăng các job QUEUED đã đến hạn.
// Máy tắt/app đóng hẳn thì không đăng được — mở lại sẽ đăng bù và thông báo.
import { executeJob, RetryablePublishError } from "../modules/publishing/publishing.service.js";
import { backoffDelayMs } from "../utils/scheduler.js";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = any;

export interface DesktopTickResult { due: number; executed: number; overdue: number; errors: string[] }

/** Một lượt quét: đăng mọi job đến hạn (kể cả quá hạn do máy tắt). */
export async function desktopSchedulerTick(
  db: Db,
  now: Date = new Date(),
  execute: (db: Db, jobId: string) => Promise<unknown> = executeJob,
): Promise<DesktopTickResult> {
  const jobs = await db.publishingJob.findMany({
    where: { status: "QUEUED", scheduledAt: { lte: now } },
    orderBy: { scheduledAt: "asc" },
    take: 20,
  });
  const result: DesktopTickResult = { due: jobs.length, executed: 0, overdue: 0, errors: [] };
  for (const job of jobs) {
    const lateMs = now.getTime() - new Date(job.scheduledAt).getTime();
    if (lateMs > 15 * 60 * 1000) result.overdue += 1;
    try {
      await execute(db, job.id);
      result.executed += 1;
    } catch (err) {
      if (err instanceof RetryablePublishError) {
        // Lỗi tạm thời của Meta: đẩy giờ thử lại theo backoff, job vẫn QUEUED.
        const attempt = Math.max(1, (job.retryCount ?? 0) + 1);
        await db.publishingJob.update({
          where: { id: job.id },
          data: { scheduledAt: new Date(now.getTime() + backoffDelayMs(attempt)) },
        }).catch(() => undefined);
        result.executed += 1;
      } else {
        result.errors.push(err instanceof Error ? err.message : "Lỗi không xác định");
      }
    }
  }
  return result;
}

/** Đếm job quá hạn lúc mở app để hiện thông báo đăng bù cho người dùng. */
export async function countOverdueJobs(db: Db, now: Date = new Date()): Promise<number> {
  const jobs = await db.publishingJob.findMany({
    where: { status: "QUEUED", scheduledAt: { lt: new Date(now.getTime() - 15 * 60 * 1000) } },
    select: { id: true },
  });
  return jobs.length;
}

export function startDesktopScheduler(
  getDb: () => Promise<Db>,
  intervalMs = 20_000,
): { stop: () => void; tickNow: () => Promise<DesktopTickResult> } {
  let running = false;
  const tickNow = async (): Promise<DesktopTickResult> => {
    if (running) return { due: 0, executed: 0, overdue: 0, errors: [] };
    running = true;
    try {
      const db = await getDb();
      const result = await desktopSchedulerTick(db);
      if (result.executed > 0) {
        console.log("[desktop] scheduler: đã xử lý " + result.executed + "/" + result.due +
          " job đến hạn" + (result.overdue ? " (" + result.overdue + " job quá hạn, đăng bù)" : ""));
      }
      return result;
    } catch (err) {
      console.error("[desktop] scheduler lỗi:", err instanceof Error ? err.message : "unknown");
      return { due: 0, executed: 0, overdue: 0, errors: [String(err)] };
    } finally {
      running = false;
    }
  };
  const timer = setInterval(() => { void tickNow(); }, intervalMs);
  timer.unref?.();
  return { stop: () => clearInterval(timer), tickNow };
}
