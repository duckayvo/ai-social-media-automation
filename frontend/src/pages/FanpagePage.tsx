import { useCallback, useEffect, useState } from "react";
import { apiFetch } from "../lib/api";

// Quản lý Fanpage (Phase 2). Dữ liệu thật từ backend; không Fanpage giả,
// không trạng thái giả. Chưa cấu hình Meta App thì hiển thị đúng thông báo đó.
interface PageDto {
  id: string;
  pageId: string;
  name: string;
  pictureUrl: string | null;
  category: string | null;
  status: string;
  statusLabel: string;
  publishCapable: boolean;
  tasks: string[];
  permissions: string[];
  hasToken: boolean;
  lastCheckedAt: string | null;
  facebookAccountName: string | null;
}

const BADGE: Record<string, string> = {
  CONNECTED: "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-100",
  NOT_CONNECTED: "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200",
  AUTHENTICATING: "bg-sky-100 text-sky-800 dark:bg-sky-900/40 dark:text-sky-100",
  TOKEN_EXPIRED: "bg-red-100 text-red-800 dark:bg-red-900/40 dark:text-red-100",
  MISSING_PERMISSION: "bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-100",
  CONNECTION_ERROR: "bg-red-100 text-red-800 dark:bg-red-900/40 dark:text-red-100",
};
const NEEDS_RECONNECT = new Set(["TOKEN_EXPIRED", "MISSING_PERMISSION", "CONNECTION_ERROR", "NOT_CONNECTED"]);

export default function FanpagePage() {
  const [pages, setPages] = useState<PageDto[]>([]);
  const [metaConfigured, setMetaConfigured] = useState<boolean | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string>("");
  const [notice, setNotice] = useState<string>("");
  const [busyId, setBusyId] = useState<string>("");

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await apiFetch<{ metaConfigured: boolean; pages: PageDto[] }>("/api/facebook/pages");
      setPages(data.pages);
      setMetaConfigured(data.metaConfigured);
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Không tải được danh sách Fanpage");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    // Kết quả OAuth do backend chuyển hướng về: ?facebook=connected|error
    const params = new URLSearchParams(window.location.search);
    const result = params.get("facebook");
    if (result === "connected") {
      setNotice(
        "Kết nối Facebook thành công: tìm thấy " + (params.get("pages") ?? "0") +
        " Fanpage, trong đó " + (params.get("publishCapable") ?? "0") + " Fanpage đủ quyền đăng bài (CREATE_CONTENT).",
      );
    } else if (result === "error") {
      setError(params.get("message") ?? "Kết nối Fanpage thất bại.");
    }
    if (result) window.history.replaceState({}, "", window.location.pathname);
    void load();
  }, [load]);

  async function connect() {
    setError("");
    try {
      const data = await apiFetch<{ url: string }>("/api/facebook/oauth/start");
      window.location.assign(data.url); // sang trang đăng nhập chính thức của Facebook
    } catch (err) {
      setError(err instanceof Error ? err.message : "Không bắt đầu được kết nối Facebook");
    }
  }

  async function refresh(page: PageDto) {
    setBusyId(page.id);
    setError("");
    try {
      const data = await apiFetch<{ page: PageDto; warningVi: string | null }>(
        "/api/facebook/pages/" + page.id + "/refresh", { method: "POST" },
      );
      setPages((prev) => prev.map((p) => (p.id === page.id ? data.page : p)));
      if (data.warningVi) setError(data.warningVi);
      else setNotice("Đã kiểm tra lại Fanpage " + data.page.name + ": " + data.page.statusLabel + ".");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Kiểm tra lại Fanpage thất bại");
    } finally {
      setBusyId("");
    }
  }

  async function disconnect(page: PageDto) {
    if (!window.confirm("Ngắt kết nối Fanpage \"" + page.name + "\"? Token đã mã hoá sẽ bị xoá khỏi hệ thống.")) return;
    setBusyId(page.id);
    setError("");
    try {
      const data = await apiFetch<{ page: PageDto; message: string }>(
        "/api/facebook/pages/" + page.id + "/disconnect", { method: "POST" },
      );
      setPages((prev) => prev.map((p) => (p.id === page.id ? data.page : p)));
      setNotice(data.message);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Ngắt kết nối thất bại");
    } finally {
      setBusyId("");
    }
  }

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-slate-600 dark:text-slate-300">
          Kết nối Fanpage qua đăng nhập chính thức của Facebook (OAuth). Hệ thống chỉ lưu token đã mã hoá ở máy chủ,
          không hiển thị token và không mô phỏng trạng thái kết nối.
        </p>
        <button
          onClick={() => void connect()}
          className="rounded-lg bg-brand-500 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-600"
        >
          Kết nối Fanpage
        </button>
      </div>

      {metaConfigured === false && (
        <p className="mb-4 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:bg-amber-900/30 dark:text-amber-100">
          Chưa cấu hình Meta App nên chưa kết nối được Facebook thật. Tạo Meta App thuộc cá nhân bạn,
          nhập App ID/Secret trong mục <strong>Cài đặt hệ thống</strong> (bản Windows) hoặc file .env trên máy chủ
          (bản VPS) — không gửi qua chat — và đăng ký Redirect URI theo hướng dẫn trong Cài đặt hệ thống.
        </p>
      )}
      {notice && (
        <p className="mb-4 rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-100">{notice}</p>
      )}
      {error && (
        <p className="mb-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800 dark:bg-red-900/30 dark:text-red-100">{error}</p>
      )}

      {loading ? (
        <p className="text-sm text-slate-500">Đang tải danh sách Fanpage…</p>
      ) : pages.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 px-4 py-10 text-center dark:border-slate-700">
          <p className="font-semibold">Chưa kết nối Fanpage nào</p>
          <p className="mx-auto mt-1 max-w-md text-sm text-slate-500">
            Bấm "Kết nối Fanpage" để đăng nhập Facebook và cấp quyền cho các Fanpage bạn quản lý.
            Chỉ Fanpage bạn có vai trò CREATE_CONTENT mới được đánh dấu đủ quyền đăng bài.
          </p>
        </div>
      ) : (
        <ul className="space-y-3">
          {pages.map((page) => (
            <li key={page.id} className="flex flex-col gap-3 rounded-xl border border-slate-200 p-4 dark:border-slate-800 sm:flex-row sm:items-center">
              {page.pictureUrl ? (
                <img src={page.pictureUrl} alt="" className="h-12 w-12 rounded-full object-cover" />
              ) : (
                <div className="flex h-12 w-12 items-center justify-center rounded-full bg-slate-200 font-bold text-slate-600 dark:bg-slate-700 dark:text-slate-200">
                  {page.name.slice(0, 1).toUpperCase()}
                </div>
              )}
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="font-semibold">{page.name}</p>
                  <span className={"rounded-full px-2 py-0.5 text-xs font-medium " + (BADGE[page.status] ?? BADGE.CONNECTION_ERROR)}>
                    {page.statusLabel}
                  </span>
                  {page.publishCapable ? (
                    <span className="rounded-full bg-brand-50 px-2 py-0.5 text-xs text-brand-700 dark:bg-slate-800 dark:text-brand-100">
                      Đủ quyền đăng bài (CREATE_CONTENT)
                    </span>
                  ) : (
                    <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                      Chưa đủ quyền đăng bài
                    </span>
                  )}
                </div>
                <p className="mt-0.5 text-xs text-slate-500">
                  Page ID: {page.pageId}
                  {page.category ? " · " + page.category : ""}
                  {page.facebookAccountName ? " · Tài khoản: " + page.facebookAccountName : ""}
                  {page.lastCheckedAt ? " · Kiểm tra lần cuối: " + new Date(page.lastCheckedAt).toLocaleString("vi-VN") : ""}
                </p>
                {(page.tasks.length > 0 || page.permissions.length > 0) && (
                  <p className="mt-1 text-xs text-slate-500">
                    {page.tasks.length > 0 && <>Vai trò trên Page: {page.tasks.join(", ")}. </>}
                    {page.permissions.length > 0 && <>Quyền đã cấp: {page.permissions.join(", ")}.</>}
                  </p>
                )}
              </div>
              <div className="flex shrink-0 flex-wrap gap-2">
                {NEEDS_RECONNECT.has(page.status) && (
                  <button onClick={() => void connect()} className="rounded-lg bg-brand-500 px-3 py-1.5 text-sm font-medium text-white hover:bg-brand-600">
                    Kết nối lại
                  </button>
                )}
                <button
                  onClick={() => void refresh(page)}
                  disabled={busyId === page.id}
                  className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm disabled:opacity-50 dark:border-slate-700"
                >
                  {busyId === page.id ? "Đang xử lý…" : "Kiểm tra lại"}
                </button>
                {page.hasToken && (
                  <button
                    onClick={() => void disconnect(page)}
                    disabled={busyId === page.id}
                    className="rounded-lg border border-red-300 px-3 py-1.5 text-sm text-red-700 disabled:opacity-50 dark:border-red-800 dark:text-red-300"
                  >
                    Ngắt kết nối
                  </button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
