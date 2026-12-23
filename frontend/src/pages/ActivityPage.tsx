import { useCallback, useEffect, useState } from "react";
import { apiFetch } from "../lib/api";

// Phase 6 (Module 11) — Nhật ký hoạt động: audit log của tổ chức.
interface LogRow {
  id: string; createdAt: string; userName: string; pageName: string | null;
  action: string; status: string; errorVi: string | null;
}
const ACTION_LABELS: Record<string, string> = {
  "auth.register": "Đăng ký tài khoản", "auth.login": "Đăng nhập",
  "facebook.connect": "Kết nối Fanpage", "facebook.refresh": "Kiểm tra Fanpage",
  "facebook.disconnect": "Ngắt kết nối Fanpage",
  "post.create": "Tạo bài viết", "post.update": "Sửa bài viết", "post.delete": "Xoá bài viết",
  "media.upload": "Tải media lên", "media.update": "Sửa media", "media.delete": "Xoá media",
  "ai.generate": "Tạo nội dung AI",
  "publishing.publish": "Đăng bài", "publishing.schedule": "Lên lịch đăng",
  "publishing.cancel": "Huỷ lịch đăng", "publishing.reschedule": "Đổi giờ đăng",
  "publishing.retry": "Thử đăng lại",
  "campaign.pause": "Tạm dừng chiến dịch", "campaign.resume": "Tiếp tục chiến dịch",
  "analytics.sync": "Đồng bộ số liệu Meta",
};

export default function ActivityPage() {
  const [logs, setLogs] = useState<LogRow[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const pageSize = 50;

  const load = useCallback(async () => {
    setError("");
    try {
      const q = "?page=" + page + "&pageSize=" + pageSize + (status ? "&status=" + status : "");
      const data = await apiFetch<{ total: number; logs: LogRow[] }>("/api/activity-logs" + q);
      setLogs(data.logs); setTotal(data.total);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Không tải được nhật ký hoạt động");
    }
  }, [page, status]);
  useEffect(() => { void load(); }, [load]);

  return (
    <div className="mt-4 space-y-3">
      <div className="flex flex-wrap items-center gap-3">
        <label className="text-sm">Kết quả
          <select value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}
            className="ml-2 rounded-lg border border-slate-300 px-2 py-1.5 dark:border-slate-700 dark:bg-slate-800">
            <option value="">Tất cả</option>
            <option value="SUCCESS">Thành công</option>
            <option value="FAILED">Thất bại</option>
          </select>
        </label>
        <span className="text-sm text-slate-500">Tổng {total} hoạt động</span>
      </div>
      {error && <p className="rounded-lg bg-red-50 p-3 text-sm text-red-700 dark:bg-red-950 dark:text-red-300">{error}</p>}
      {logs.length === 0 && !error
        ? <p className="text-sm text-slate-500">Chưa có hoạt động nào được ghi lại.</p>
        : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead><tr className="border-b border-slate-200 dark:border-slate-700">
                <th className="py-2 pr-2">Thời gian</th><th className="py-2 pr-2">Người dùng</th>
                <th className="py-2 pr-2">Fanpage</th><th className="py-2 pr-2">Hành động</th>
                <th className="py-2">Kết quả</th>
              </tr></thead>
              <tbody>
                {logs.map((log) => (
                  <tr key={log.id} className="border-b border-slate-100 dark:border-slate-800">
                    <td className="py-2 pr-2 whitespace-nowrap">
                      {new Date(log.createdAt).toLocaleString("vi-VN")}
                    </td>
                    <td className="py-2 pr-2">{log.userName}</td>
                    <td className="py-2 pr-2">{log.pageName ?? "—"}</td>
                    <td className="py-2 pr-2">{ACTION_LABELS[log.action] ?? log.action}</td>
                    <td className="py-2">
                      {log.status === "SUCCESS"
                        ? <span className="text-green-600">Thành công</span>
                        : <span className="text-red-600">Thất bại{log.errorVi ? " — " + log.errorVi : ""}</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      <div className="flex gap-2">
        <button disabled={page <= 1} onClick={() => setPage(page - 1)}
          className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm disabled:opacity-50 dark:border-slate-700">
          Trang trước
        </button>
        <span className="py-1.5 text-sm">Trang {page}</span>
        <button disabled={page * pageSize >= total} onClick={() => setPage(page + 1)}
          className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm disabled:opacity-50 dark:border-slate-700">
          Trang sau
        </button>
      </div>
    </div>
  );
}
