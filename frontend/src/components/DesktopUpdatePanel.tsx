import { useState } from "react";
import { apiFetch } from "../lib/api";

// Thẻ cập nhật dùng ở màn hình đăng nhập / màn hình lỗi bản Windows:
// người bị khoá ngoài tài khoản vẫn nhận được bản sửa lỗi. Backend kiểm
// SHA-256 từng tệp từ repo chính thức; ở đây vẫn bắt bấm xác nhận rõ ràng.
interface UpdateCheck {
  currentVersion: string; latestVersion: string | null; updateAvailable: boolean;
  requiresInstaller: boolean; requiresInstallerReason: string | null; notes: string;
}

export default function DesktopUpdatePanel() {
  const [update, setUpdate] = useState<UpdateCheck | null>(null);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");

  async function check() {
    setError(""); setBusy("Đang kiểm tra bản mới…");
    try {
      const data = await apiFetch<UpdateCheck>("/api/desktop/update/check");
      setUpdate(data);
      setBusy(data.updateAvailable
        ? "Có bản mới " + data.latestVersion + (data.notes ? " — " + data.notes : "")
        : "App đang ở bản mới nhất (" + data.currentVersion + ").");
    } catch (err) {
      setBusy("");
      setError(err instanceof Error ? err.message : "Chưa kiểm tra được bản cập nhật");
    }
  }

  async function apply() {
    if (!update?.latestVersion) return;
    if (!window.confirm("Cập nhật app lên bản " + update.latestVersion +
      "? Dữ liệu và Fanpage đã kết nối giữ nguyên, app sẽ tự khởi động lại.")) return;
    setError(""); setBusy("Đang tải và kiểm tra bản cập nhật…");
    try {
      const data = await apiFetch<{ message: string; version: string; restarting: boolean }>(
        "/api/desktop/update/apply", { method: "POST", body: "{}" });
      setBusy(data.message);
      if (data.restarting) {
        for (let i = 0; i < 40; i++) {
          await new Promise((r) => setTimeout(r, 1500));
          try {
            const s = await apiFetch<{ version?: string }>("/api/desktop/status");
            if (s.version === data.version) { window.location.reload(); return; }
          } catch { /* backend đang khởi động lại */ }
        }
        setBusy("App đang khởi động lại lâu hơn thường lệ. Hãy đóng cửa sổ rồi mở lại từ khay hệ thống.");
      }
    } catch (err) {
      setBusy("");
      setError(err instanceof Error ? err.message : "Cập nhật chưa thành công");
    }
  }

  return (
    <section className="mt-4 space-y-2 rounded-2xl border border-slate-200 bg-white p-4 text-sm shadow-sm dark:border-slate-800 dark:bg-slate-900">
      <h2 className="font-semibold">Cập nhật ứng dụng</h2>
      <p className="text-slate-500">
        Kiểm tra và cài bản sửa lỗi ngay tại đây, không cần đăng nhập.
        Dữ liệu trên máy giữ nguyên.
      </p>
      {busy && <p role="status" className="rounded-lg bg-emerald-50 px-3 py-2 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-200">{busy}</p>}
      {error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-red-700 dark:bg-red-900/30 dark:text-red-200">{error}</p>}
      {update?.requiresInstaller && update.requiresInstallerReason && (
        <p className="rounded-lg bg-amber-50 px-3 py-2 text-amber-800 dark:bg-amber-900/30 dark:text-amber-200">
          {update.requiresInstallerReason}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={check}
          className="rounded-lg border border-slate-300 px-3 py-2 font-medium dark:border-slate-700">
          Kiểm tra bản cập nhật
        </button>
        {update?.updateAvailable && !update.requiresInstaller && (
          <button type="button" onClick={apply}
            className="rounded-lg bg-brand-500 px-3 py-2 font-semibold text-white hover:bg-brand-600">
            Cập nhật ngay lên {update.latestVersion}
          </button>
        )}
      </div>
    </section>
  );
}
