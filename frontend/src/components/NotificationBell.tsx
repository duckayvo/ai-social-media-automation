import { useCallback, useEffect, useState } from "react";
import { apiFetch } from "../lib/api";

// Phase 6 (Module 11) — chuông thông báo: đăng thành công/thất bại, token hết
// hạn, mất quyền, lịch chậm, tải media/AI thất bại.
interface Notice {
  id: string; typeLabel: string; titleVi: string; bodyVi: string | null;
  isRead: boolean; createdAt: string;
}

export default function NotificationBell() {
  const [open, setOpen] = useState(false);
  const [notices, setNotices] = useState<Notice[]>([]);
  const [unread, setUnread] = useState(0);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try {
      const data = await apiFetch<{ unreadCount: number; notifications: Notice[] }>("/api/notifications?limit=30");
      setNotices(data.notifications); setUnread(data.unreadCount); setError("");
    } catch {
      setError("Chưa tải được thông báo (kiểm tra cơ sở dữ liệu).");
    }
  }, []);
  useEffect(() => {
    void load();
    const timer = setInterval(() => void load(), 60000);
    return () => clearInterval(timer);
  }, [load]);

  async function markRead(id: string) {
    await apiFetch("/api/notifications/" + id + "/read", { method: "POST", body: "{}" }).catch(() => undefined);
    await load();
  }
  async function markAll() {
    await apiFetch("/api/notifications/read-all", { method: "POST", body: "{}" }).catch(() => undefined);
    await load();
  }

  return (
    <div className="relative">
      <button aria-label={"Thông báo" + (unread ? " (" + unread + " chưa đọc)" : "")}
        onClick={() => { setOpen(!open); if (!open) void load(); }}
        className="relative rounded-lg border border-slate-300 px-3 py-1.5 text-sm dark:border-slate-700">
        Thông báo
        {unread > 0 && (
          <span className="absolute -right-1.5 -top-1.5 rounded-full bg-red-500 px-1.5 text-[11px] font-bold text-white">
            {unread > 99 ? "99+" : unread}
          </span>
        )}
      </button>
      {open && (
        <div className="absolute right-0 z-20 mt-2 w-80 rounded-xl border border-slate-200 bg-white p-3 shadow-lg dark:border-slate-700 dark:bg-slate-900">
          <div className="mb-2 flex items-center justify-between">
            <p className="font-semibold">Thông báo</p>
            {unread > 0 && (
              <button onClick={() => void markAll()} className="text-xs text-brand-500 underline">
                Đánh dấu đã đọc tất cả
              </button>
            )}
          </div>
          {error && <p className="text-sm text-slate-500">{error}</p>}
          {!error && notices.length === 0 && <p className="text-sm text-slate-500">Chưa có thông báo nào.</p>}
          <ul className="max-h-80 space-y-2 overflow-y-auto">
            {notices.map((n) => (
              <li key={n.id}
                className={"rounded-lg p-2 text-sm " + (n.isRead ? "" : "bg-brand-50 dark:bg-slate-800")}>
                <button className="w-full text-left" onClick={() => void markRead(n.id)}>
                  <span className="font-medium">{n.titleVi}</span>
                  <span className="ml-1 text-xs text-slate-500">{n.typeLabel}</span>
                  {n.bodyVi && <span className="block text-slate-600 dark:text-slate-300">{n.bodyVi}</span>}
                  <span className="block text-xs text-slate-500">
                    {new Date(n.createdAt).toLocaleString("vi-VN")}{n.isRead ? "" : " · Chưa đọc"}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
