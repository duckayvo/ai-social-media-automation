import { useCallback, useEffect, useMemo, useState } from "react";
import { apiFetch } from "../lib/api";

// Lịch đăng bài (Phase 5): ngày/tuần/tháng, đổi giờ, huỷ, thử lại job thất bại,
// tạm dừng/tiếp tục chiến dịch, nhật ký đăng bài. Trạng thái hiển thị đúng
// dữ liệu máy chủ — bài chỉ "Đã đăng thành công" khi Meta đã trả ID thật.
const btnCls = "rounded-lg border border-slate-300 px-3 py-1.5 text-sm dark:border-slate-700";
const inputCls = "rounded-lg border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800";

interface ScheduleDto {
  id: string; postId: string; campaignId: string | null; pageName: string | null;
  postTitle: string | null; postBody: string | null; scheduledAt: string; timezone: string;
  recurrenceRule: string | null; status: string; isPaused: boolean;
  targetStatus: string | null; targetStatusLabel: string | null;
  facebookPostId: string | null; facebookPostUrl: string | null; lastError: string | null;
  job: { id: string; status: string; retryCount: number; maxAttempts: number; lastError: string | null } | null;
}
interface FailedJob {
  id: string; pageName: string | null; postTitle: string | null; scheduledAt: string;
  retryCount: number; maxAttempts: number; lastError: string | null;
}
interface LogDto { id: string; level: string; message: string; metaErrorCode: number | null; createdAt: string }
interface Campaign { id: string; name: string; isPaused: boolean }

type ViewMode = "day" | "week" | "month";
const STATUS_BADGE: Record<string, string> = {
  PENDING: "bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-100",
  PAUSED: "bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-200",
  CANCELLED: "bg-slate-100 text-slate-500 line-through dark:bg-slate-800",
  COMPLETED: "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-100",
  FAILED: "bg-red-100 text-red-800 dark:bg-red-900/40 dark:text-red-100",
};
const SCHEDULE_LABEL: Record<string, string> = {
  PENDING: "Đang chờ đăng", PAUSED: "Đã tạm dừng", CANCELLED: "Đã hủy",
  COMPLETED: "Đã đăng thành công", FAILED: "Đăng thất bại",
};

function startOfDay(d: Date) { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; }
function addDays(d: Date, n: number) { const x = new Date(d); x.setDate(x.getDate() + n); return x; }
function rangeFor(view: ViewMode, anchor: Date): { from: Date; to: Date; days: Date[] } {
  if (view === "day") {
    const from = startOfDay(anchor);
    return { from, to: addDays(from, 1), days: [from] };
  }
  if (view === "week") {
    const monday = addDays(startOfDay(anchor), -((anchor.getDay() + 6) % 7));
    return { from: monday, to: addDays(monday, 7), days: Array.from({ length: 7 }, (_, i) => addDays(monday, i)) };
  }
  const first = new Date(anchor.getFullYear(), anchor.getMonth(), 1);
  const gridStart = addDays(first, -((first.getDay() + 6) % 7));
  const days = Array.from({ length: 42 }, (_, i) => addDays(gridStart, i));
  return { from: days[0], to: addDays(days[41], 1), days };
}

export default function CalendarPage() {
  const [view, setView] = useState<ViewMode>("week");
  const [anchor, setAnchor] = useState(() => new Date());
  const [schedules, setSchedules] = useState<ScheduleDto[]>([]);
  const [failedJobs, setFailedJobs] = useState<FailedJob[]>([]);
  const [logs, setLogs] = useState<LogDto[]>([]);
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [workerHealth, setWorkerHealth] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [editing, setEditing] = useState<ScheduleDto | null>(null);
  const [editTime, setEditTime] = useState("");

  const range = useMemo(() => rangeFor(view, anchor), [view, anchor]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ from: range.from.toISOString(), to: range.to.toISOString() });
      const [sched, failed, logData, campaignData, health] = await Promise.all([
        apiFetch<{ schedules: ScheduleDto[] }>("/api/schedules?" + params.toString()),
        apiFetch<{ jobs: FailedJob[] }>("/api/publishing/failed-jobs").catch(() => ({ jobs: [] as FailedJob[] })),
        apiFetch<{ logs: LogDto[] }>("/api/publishing/logs?limit=50").catch(() => ({ logs: [] as LogDto[] })),
        apiFetch<{ campaigns: Campaign[] }>("/api/posts/campaigns").catch(() => ({ campaigns: [] as Campaign[] })),
        apiFetch<{ messageVi: string }>("/api/publishing/worker-health").catch(() => ({ messageVi: "" })),
      ]);
      setSchedules(sched.schedules); setFailedJobs(failed.jobs); setLogs(logData.logs);
      setCampaigns(campaignData.campaigns); setWorkerHealth(health.messageVi);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Không tải được lịch đăng bài");
    } finally { setLoading(false); }
  }, [range.from, range.to]);
  useEffect(() => { void load(); }, [load]);

  function move(step: number) {
    if (view === "day") setAnchor((a) => addDays(a, step));
    else if (view === "week") setAnchor((a) => addDays(a, step * 7));
    else setAnchor((a) => new Date(a.getFullYear(), a.getMonth() + step, 1));
  }

  async function act(fn: () => Promise<unknown>, successVi: string) {
    setError(""); setNotice("");
    try { await fn(); setNotice(successVi); void load(); }
    catch (err) { setError(err instanceof Error ? err.message : "Thao tác thất bại"); }
  }
  async function cancel(s: ScheduleDto) {
    if (!window.confirm("Huỷ lịch đăng lên Fanpage \"" + (s.pageName ?? "") + "\" lúc " +
      new Date(s.scheduledAt).toLocaleString("vi-VN") + "?")) return;
    await act(() => apiFetch("/api/schedules/" + s.id + "/cancel", { method: "POST" }), "Đã huỷ lịch đăng.");
  }
  async function saveReschedule() {
    if (!editing || !editTime) return;
    await act(async () => {
      await apiFetch("/api/schedules/" + editing.id + "/reschedule", {
        method: "POST",
        body: JSON.stringify({ scheduledAt: editTime, timezone: editing.timezone }),
      });
      setEditing(null);
    }, "Đã đổi giờ đăng. Worker sẽ đăng tự động vào giờ mới (múi giờ " + editing.timezone + ").");
  }
  async function retry(job: FailedJob) {
    const unknown = /không rõ bài đã đăng hay chưa/i.test(job.lastError ?? "");
    if (unknown && !window.confirm(
      "Lần đăng trước không rõ kết quả từ Meta. Anh/chị đã kiểm tra Fanpage và chắc chắn bài CHƯA xuất hiện? " +
      "Bấm OK để thử đăng lại (có thể trùng bài nếu bài đã đăng).")) return;
    await act(() => apiFetch("/api/publishing/jobs/" + job.id + "/retry", {
      method: "POST", body: JSON.stringify({ confirmUnknown: unknown }),
    }), "Đã đưa job vào hàng đợi đăng lại. Kết quả sẽ hiện trong nhật ký khi Meta phản hồi.");
  }
  async function toggleCampaign(c: Campaign) {
    await act(() => apiFetch("/api/campaigns/" + c.id + (c.isPaused ? "/resume" : "/pause"), { method: "POST" }),
      c.isPaused ? "Đã tiếp tục đăng bài cho chiến dịch \"" + c.name + "\"." : "Đã tạm dừng đăng bài cho chiến dịch \"" + c.name + "\".");
  }

  const byDay = (day: Date) => schedules.filter((s) => {
    const at = new Date(s.scheduledAt);
    return at >= startOfDay(day) && at < addDays(startOfDay(day), 1);
  });

  function scheduleCard(s: ScheduleDto) {
    return (
      <article key={s.id} className="mb-2 rounded-lg border border-slate-200 p-2 text-sm dark:border-slate-700">
        <div className="flex flex-wrap items-center gap-1">
          <span className="font-semibold">{new Date(s.scheduledAt).toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" })}</span>
          <span className={"rounded-full px-2 py-0.5 text-xs font-medium " + (STATUS_BADGE[s.status] ?? STATUS_BADGE.PENDING)}>
            {SCHEDULE_LABEL[s.status] ?? s.status}
          </span>
          {s.recurrenceRule && <span className="text-xs text-slate-500">Lịch lặp</span>}
        </div>
        <p className="font-medium">{s.pageName ?? "Fanpage"}</p>
        <p className="line-clamp-2 text-slate-600 dark:text-slate-300">{s.postTitle ?? s.postBody ?? ""}</p>
        {s.facebookPostUrl && (
          <a className="text-sky-600 underline" href={s.facebookPostUrl} target="_blank" rel="noreferrer">
            Xem bài trên Facebook (ID: {s.facebookPostId})
          </a>
        )}
        {s.lastError && <p className="text-xs text-red-600">{s.lastError}</p>}
        {(s.status === "PENDING" || s.status === "PAUSED") && (
          <div className="mt-1 flex gap-1">
            <button className={btnCls} onClick={() => {
              setEditing(s);
              setEditTime(new Date(s.scheduledAt).toISOString().slice(0, 16));
            }}>Đổi giờ</button>
            <button className={btnCls + " text-red-600"} onClick={() => void cancel(s)}>Huỷ lịch</button>
          </div>
        )}
      </article>
    );
  }

  return (
    <div className="space-y-6">
      {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-900/30 dark:text-red-100">{error}</p>}
      {notice && <p className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-100">{notice}</p>}
      {workerHealth && <p className="text-xs text-slate-500">{workerHealth}</p>}

      <div className="flex flex-wrap items-center gap-2">
        {(["day", "week", "month"] as ViewMode[]).map((v) => (
          <button key={v} onClick={() => setView(v)}
            className={"rounded-lg px-3 py-1.5 text-sm " + (view === v ? "bg-brand-500 font-semibold text-white" : "border border-slate-300 dark:border-slate-700")}>
            {v === "day" ? "Ngày" : v === "week" ? "Tuần" : "Tháng"}
          </button>
        ))}
        <button className={btnCls} onClick={() => move(-1)}>← Trước</button>
        <button className={btnCls} onClick={() => setAnchor(new Date())}>Hôm nay</button>
        <button className={btnCls} onClick={() => move(1)}>Sau →</button>
        <span className="text-sm text-slate-500">
          {range.from.toLocaleDateString("vi-VN")} – {addDays(range.to, -1).toLocaleDateString("vi-VN")} · múi giờ hiển thị theo máy của bạn, lịch lưu kèm múi giờ riêng từng bài
        </span>
      </div>

      {editing && (
        <section className="rounded-xl border border-brand-500 p-4">
          <h3 className="mb-2 font-semibold">Đổi giờ đăng — {editing.pageName ?? "Fanpage"}</h3>
          <p className="mb-2 text-sm text-slate-600 dark:text-slate-300">
            Giờ hiện tại: {new Date(editing.scheduledAt).toLocaleString("vi-VN")} ({editing.timezone})
          </p>
          <div className="flex flex-wrap gap-2">
            <input type="datetime-local" className={inputCls} value={editTime} onChange={(e) => setEditTime(e.target.value)} />
            <button className="rounded-lg bg-brand-500 px-4 py-2 text-sm font-semibold text-white" onClick={() => void saveReschedule()}>
              Lưu giờ mới
            </button>
            <button className={btnCls} onClick={() => setEditing(null)}>Huỷ</button>
          </div>
        </section>
      )}

      {loading ? <p className="text-sm text-slate-500">Đang tải lịch đăng bài…</p>
        : schedules.length === 0 ? (
          <p className="rounded-xl border border-dashed border-slate-300 p-8 text-center text-slate-500 dark:border-slate-700">
            Chưa có lịch đăng nào trong khoảng thời gian này. Vào Quản lý bài viết, chọn bài và bấm "Lên lịch đăng".
          </p>
        ) : (
          <div className={"grid gap-3 " + (view === "day" ? "grid-cols-1" : view === "week" ? "md:grid-cols-7" : "md:grid-cols-7")}>
            {range.days.map((day) => (
              <section key={day.toISOString()} className="min-h-24 rounded-xl border border-slate-200 p-2 dark:border-slate-700">
                <p className={"mb-2 text-xs font-semibold " +
                  (startOfDay(day).getTime() === startOfDay(new Date()).getTime() ? "text-brand-500" : "text-slate-500")}>
                  {day.toLocaleDateString("vi-VN", { weekday: "short", day: "2-digit", month: "2-digit" })}
                </p>
                {byDay(day).map(scheduleCard)}
              </section>
            ))}
          </div>
        )}

      {campaigns.length > 0 && (
        <section>
          <h3 className="mb-2 font-semibold">Chiến dịch nội dung</h3>
          <div className="flex flex-wrap gap-2">
            {campaigns.map((c) => (
              <span key={c.id} className="flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-1.5 text-sm dark:border-slate-700">
                {c.name} {c.isPaused ? "(đang tạm dừng)" : ""}
                <button className={btnCls} onClick={() => void toggleCampaign(c)}>
                  {c.isPaused ? "Tiếp tục đăng" : "Tạm dừng đăng"}
                </button>
              </span>
            ))}
          </div>
        </section>
      )}

      <section>
        <h3 className="mb-2 font-semibold">Job đăng bài thất bại</h3>
        {failedJobs.length === 0 ? (
          <p className="text-sm text-slate-500">Không có job đăng bài nào thất bại.</p>
        ) : failedJobs.map((job) => (
          <article key={job.id} className="mb-2 flex flex-wrap items-center gap-2 rounded-lg border border-red-200 p-3 text-sm dark:border-red-900/50">
            <span className="font-medium">{job.pageName ?? "Fanpage"}</span>
            <span>{job.postTitle ?? ""}</span>
            <span className="text-xs text-slate-500">
              Dự kiến {new Date(job.scheduledAt).toLocaleString("vi-VN")} · đã thử {job.retryCount}/{job.maxAttempts} lần
            </span>
            {job.lastError && <span className="w-full text-xs text-red-600">{job.lastError}</span>}
            <button className={btnCls} onClick={() => void retry(job)}>Thử đăng lại</button>
          </article>
        ))}
      </section>

      <section>
        <h3 className="mb-2 font-semibold">Nhật ký đăng bài gần nhất</h3>
        {logs.length === 0 ? (
          <p className="text-sm text-slate-500">Chưa có nhật ký đăng bài nào.</p>
        ) : (
          <ul className="space-y-1 text-sm">
            {logs.map((log) => (
              <li key={log.id} className="rounded-lg bg-slate-50 px-3 py-2 dark:bg-slate-800/60">
                <span className="text-xs text-slate-500">{new Date(log.createdAt).toLocaleString("vi-VN")} · </span>
                <span className={log.level === "ERROR" ? "text-red-600" : ""}>{log.message}</span>
                {log.metaErrorCode !== null && log.metaErrorCode !== -1 && (
                  <span className="text-xs text-slate-500"> (Meta {log.metaErrorCode})</span>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
