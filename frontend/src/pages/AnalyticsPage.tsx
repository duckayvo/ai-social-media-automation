import { useCallback, useEffect, useState } from "react";
import { apiDownload, apiFetch } from "../lib/api";

// Phase 6 — Phân tích hiệu quả. Internal counts from our DB; engagement only
// from real Meta sync snapshots. Null metric renders the unavailable label,
// never 0.
const UNAVAILABLE = "Chưa có dữ liệu — thiếu quyền/kết nối";
type Num = number | null;
interface Overview {
  published: number; failed: number; needsReauth: number; pending: number; planned: number;
  draft: number; cancelled: number; successRate: Num; failureRate: Num;
  scheduledPending: number; failedJobs: number;
  engagement: {
    reactions: Num; comments: Num; shares: Num; impressions: Num; reach: Num; engagedUsers: Num;
    postsWithData: number; postsPublished: number; status: string; messageVi: string;
  };
  noteVi: string;
}
interface PageRow {
  pageId: string; name: string; published: number; failed: number; pending: number; planned: number;
  successRate: Num; reactions: Num; comments: Num; shares: Num; impressions: Num; reach: Num;
  insightsStatus: string; insightsMessageVi: string | null;
}
interface CategoryRow { key: string; label: string; published: number; failed: number; total: number; successRate: Num }
interface Bucket { bucket: string; published: number; failed: number; pending: number; planned: number }
interface TopPost {
  targetId: string; facebookPostUrl: string; title: string | null; bodyPreview: string;
  pageName: string; categoryLabel: string | null; publishedAt: string | null;
  reactions: Num; comments: Num; shares: Num; impressions: Num; reach: Num; engagement: Num;
  metricsStatus: string; metricsMessageVi: string | null;
}
interface SyncResult {
  status: string; syncedPosts: number; syncedPages: number; messageVi: string;
  unavailable: Array<{ pageName: string; facebookPostId: string | null; reasonVi: string }>;
}

const fmt = (v: Num) => (v === null || v === undefined ? UNAVAILABLE : v.toLocaleString("vi-VN"));
const fmtRate = (v: Num) => (v === null || v === undefined ? "Chưa có lượt đăng nào" : v + "%");
const isoDay = (d: Date) => d.toISOString().slice(0, 10);

function Kpi({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="rounded-xl border border-slate-200 p-3 dark:border-slate-700">
      <p className="text-xs text-slate-500">{label}</p>
      <p className="mt-1 text-xl font-bold">{value}</p>
      {sub && <p className="text-xs text-slate-500">{sub}</p>}
    </div>
  );
}

export default function AnalyticsPage() {
  const [from, setFrom] = useState(isoDay(new Date(Date.now() - 30 * 86400000)));
  const [to, setTo] = useState(isoDay(new Date()));
  const [granularity, setGranularity] = useState("day");
  const [overview, setOverview] = useState<Overview | null>(null);
  const [pages, setPages] = useState<PageRow[]>([]);
  const [categories, setCategories] = useState<CategoryRow[]>([]);
  const [buckets, setBuckets] = useState<Bucket[]>([]);
  const [topPosts, setTopPosts] = useState<TopPost[]>([]);
  const [error, setError] = useState("");
  const [syncing, setSyncing] = useState(false);
  const [syncResult, setSyncResult] = useState<SyncResult | null>(null);

  const load = useCallback(async () => {
    setError("");
    const q = "?from=" + from + "T00:00:00&to=" + to + "T23:59:59";
    try {
      const [ov, pg, cat, ts, tp] = await Promise.all([
        apiFetch<Overview>("/api/analytics/overview" + q),
        apiFetch<{ pages: PageRow[] }>("/api/analytics/pages" + q),
        apiFetch<{ categories: CategoryRow[] }>("/api/analytics/categories" + q),
        apiFetch<{ buckets: Bucket[] }>("/api/analytics/timeseries" + q + "&granularity=" + granularity),
        apiFetch<{ posts: TopPost[] }>("/api/analytics/posts" + q),
      ]);
      setOverview(ov); setPages(pg.pages); setCategories(cat.categories);
      setBuckets(ts.buckets); setTopPosts(tp.posts);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Không tải được số liệu phân tích");
    }
  }, [from, to, granularity]);
  useEffect(() => { void load(); }, [load]);

  async function sync() {
    setSyncing(true); setSyncResult(null);
    try {
      const result = await apiFetch<SyncResult>("/api/analytics/sync", { method: "POST", body: "{}" });
      setSyncResult(result);
      await load();
    } catch (e) {
      setSyncResult({ status: "error", syncedPosts: 0, syncedPages: 0, unavailable: [],
        messageVi: e instanceof Error ? e.message : "Đồng bộ thất bại" });
    } finally { setSyncing(false); }
  }

  const maxBucket = Math.max(1, ...buckets.map((b) => b.published + b.failed));
  const maxCategory = Math.max(1, ...categories.map((c) => c.published));
  const eng = overview?.engagement;

  return (
    <div className="mt-4 space-y-5">
      <div className="flex flex-wrap items-end gap-3">
        <label className="text-sm">Từ ngày
          <input type="date" value={from} onChange={(e) => setFrom(e.target.value)}
            className="mt-1 block rounded-lg border border-slate-300 px-2 py-1.5 dark:border-slate-700 dark:bg-slate-800" />
        </label>
        <label className="text-sm">Đến ngày
          <input type="date" value={to} onChange={(e) => setTo(e.target.value)}
            className="mt-1 block rounded-lg border border-slate-300 px-2 py-1.5 dark:border-slate-700 dark:bg-slate-800" />
        </label>
        <label className="text-sm">Đơn vị biểu đồ
          <select value={granularity} onChange={(e) => setGranularity(e.target.value)}
            className="mt-1 block rounded-lg border border-slate-300 px-2 py-1.5 dark:border-slate-700 dark:bg-slate-800">
            <option value="day">Theo ngày</option>
            <option value="week">Theo tuần</option>
            <option value="month">Theo tháng</option>
          </select>
        </label>
        <button onClick={() => void sync()} disabled={syncing}
          className="rounded-lg bg-brand-500 px-3 py-2 text-sm font-semibold text-white disabled:opacity-50">
          {syncing ? "Đang đồng bộ từ Meta…" : "Đồng bộ số liệu từ Meta"}
        </button>
        <button onClick={() => void apiDownload(
            "/api/analytics/export.csv?from=" + from + "T00:00:00&to=" + to + "T23:59:59",
            "bao-cao-hieu-qua.csv").catch((e) => setError(e instanceof Error ? e.message : "Xuất CSV thất bại"))}
          className="rounded-lg border border-slate-300 px-3 py-2 text-sm dark:border-slate-700">
          Xuất báo cáo CSV
        </button>
      </div>

      {error && <p className="rounded-lg bg-red-50 p-3 text-sm text-red-700 dark:bg-red-950 dark:text-red-300">{error}</p>}
      {syncResult && (
        <div className="rounded-lg bg-slate-50 p-3 text-sm dark:bg-slate-800">
          <p>{syncResult.messageVi}</p>
          {syncResult.unavailable.length > 0 && (
            <ul className="mt-2 list-disc space-y-1 pl-5 text-slate-600 dark:text-slate-300">
              {syncResult.unavailable.map((u, i) => (
                <li key={i}>{u.pageName}: {u.reasonVi}</li>
              ))}
            </ul>
          )}
        </div>
      )}

      {overview && (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <Kpi label="Đã đăng thành công" value={String(overview.published)} />
            <Kpi label="Đăng thất bại" value={String(overview.failed + overview.needsReauth)}
              sub={overview.needsReauth ? overview.needsReauth + " bài cần xác thực lại" : undefined} />
            <Kpi label="Tỉ lệ thành công" value={fmtRate(overview.successRate)} />
            <Kpi label="Đang chờ / đã lên lịch" value={String(overview.pending + overview.planned)}
              sub={overview.scheduledPending + " lịch đang chờ · " + overview.failedJobs + " job thất bại"} />
            <Kpi label="Cảm xúc" value={fmt(eng?.reactions ?? null)} />
            <Kpi label="Bình luận" value={fmt(eng?.comments ?? null)} />
            <Kpi label="Chia sẻ" value={fmt(eng?.shares ?? null)} />
            <Kpi label="Lượt hiển thị / Tiếp cận"
              value={eng?.impressions == null && eng?.reach == null ? UNAVAILABLE
                : fmt(eng?.impressions ?? null) + " / " + fmt(eng?.reach ?? null)} />
          </div>
          <p className="text-xs text-slate-500">{eng?.messageVi} {overview.noteVi}</p>
        </>
      )}

      <section>
        <h3 className="mb-2 font-semibold">Bài đăng theo thời gian (giờ Việt Nam)</h3>
        {buckets.every((b) => b.published + b.failed === 0)
          ? <p className="text-sm text-slate-500">Chưa có lượt đăng nào trong khoảng ngày này.</p>
          : (
            <div className="flex items-end gap-1 overflow-x-auto pb-1" role="img"
              aria-label="Biểu đồ cột số bài đã đăng và thất bại theo thời gian">
              {buckets.map((b) => (
                <div key={b.bucket} className="flex min-w-8 flex-col items-center gap-1"
                  title={b.bucket + ": đã đăng " + b.published + ", thất bại " + b.failed}>
                  <div className="flex h-28 w-6 flex-col justify-end overflow-hidden rounded bg-slate-100 dark:bg-slate-800">
                    <div className="bg-red-400" style={{ height: (b.failed / maxBucket) * 100 + "%" }} />
                    <div className="bg-brand-500" style={{ height: (b.published / maxBucket) * 100 + "%" }} />
                  </div>
                  <span className="text-[10px] text-slate-500">{b.bucket.slice(5)}</span>
                </div>
              ))}
            </div>
          )}
        <p className="text-xs text-slate-500">Cột xanh: đã đăng thành công · Cột đỏ: thất bại. Số liệu từ cơ sở dữ liệu hệ thống.</p>
      </section>

      <section>
        <h3 className="mb-2 font-semibold">So sánh Fanpage</h3>
        {pages.length === 0
          ? <p className="text-sm text-slate-500">Chưa kết nối Fanpage nào.</p>
          : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead><tr className="border-b border-slate-200 dark:border-slate-700">
                  <th className="py-2 pr-2">Fanpage</th><th className="py-2 pr-2">Đã đăng</th>
                  <th className="py-2 pr-2">Thất bại</th><th className="py-2 pr-2">Tỉ lệ thành công</th>
                  <th className="py-2 pr-2">Cảm xúc</th><th className="py-2 pr-2">Bình luận</th>
                  <th className="py-2 pr-2">Chia sẻ</th><th className="py-2">Tiếp cận</th>
                </tr></thead>
                <tbody>
                  {pages.map((p) => (
                    <tr key={p.pageId} className="border-b border-slate-100 dark:border-slate-800">
                      <td className="py-2 pr-2 font-medium">{p.name}
                        {p.insightsMessageVi && <span className="block text-xs font-normal text-slate-500">{p.insightsMessageVi}</span>}
                      </td>
                      <td className="py-2 pr-2">{p.published}</td>
                      <td className="py-2 pr-2">{p.failed}</td>
                      <td className="py-2 pr-2">{fmtRate(p.successRate)}</td>
                      <td className="py-2 pr-2">{fmt(p.reactions)}</td>
                      <td className="py-2 pr-2">{fmt(p.comments)}</td>
                      <td className="py-2 pr-2">{fmt(p.shares)}</td>
                      <td className="py-2">{fmt(p.reach)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
      </section>

      <section>
        <h3 className="mb-2 font-semibold">So sánh nhóm nội dung</h3>
        <div className="space-y-1.5">
          {categories.map((c) => (
            <div key={c.key} className="flex items-center gap-2 text-sm">
              <span className="w-52 shrink-0">{c.label}</span>
              <div className="h-4 flex-1 rounded bg-slate-100 dark:bg-slate-800">
                <div className="h-4 rounded bg-brand-500" style={{ width: (c.published / maxCategory) * 100 + "%" }} />
              </div>
              <span className="w-36 shrink-0 text-slate-500">
                {c.published} đã đăng · {c.failed} thất bại
              </span>
            </div>
          ))}
        </div>
      </section>

      <section>
        <h3 className="mb-2 font-semibold">Bài viết hiệu quả nhất (theo tương tác đã đồng bộ)</h3>
        {topPosts.length === 0
          ? <p className="text-sm text-slate-500">Chưa có bài nào đăng thành công trong khoảng ngày này.</p>
          : (
            <ul className="space-y-2">
              {topPosts.map((p) => (
                <li key={p.targetId} className="rounded-xl border border-slate-200 p-3 text-sm dark:border-slate-700">
                  <p className="font-medium">{p.title || p.bodyPreview || "(Không có tiêu đề)"}</p>
                  <p className="text-xs text-slate-500">
                    {p.pageName}{p.categoryLabel ? " · " + p.categoryLabel : ""}
                    {p.publishedAt ? " · " + new Date(p.publishedAt).toLocaleString("vi-VN") : ""}
                    {" · "}<a className="text-brand-500 underline" href={p.facebookPostUrl} target="_blank" rel="noreferrer">Mở bài trên Facebook</a>
                  </p>
                  <p className="mt-1">
                    {p.metricsStatus === "available"
                      ? "Cảm xúc " + fmt(p.reactions) + " · Bình luận " + fmt(p.comments) +
                        " · Chia sẻ " + fmt(p.shares) + " · Tiếp cận " + fmt(p.reach)
                      : (p.metricsMessageVi ?? UNAVAILABLE)}
                  </p>
                </li>
              ))}
            </ul>
          )}
      </section>
    </div>
  );
}
