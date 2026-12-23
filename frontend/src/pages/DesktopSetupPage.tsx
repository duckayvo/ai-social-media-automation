import { useState } from "react";
import { apiFetch } from "../lib/api";

// Thiết lập lần đầu của bản Windows: tạo tổ chức + tài khoản quản trị.
// Không có mật khẩu mặc định — anh tự đặt mật khẩu tại đây.
export default function DesktopSetupPage({ onDone }: { onDone: () => void }) {
  const [form, setForm] = useState({ fullName: "", organizationName: "", email: "", password: "", confirm: "" });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setForm({ ...form, [k]: e.target.value });
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setError("");
    if (form.password !== form.confirm) { setError("Mật khẩu nhập lại chưa khớp."); return; }
    setBusy(true);
    try {
      await apiFetch("/api/desktop/setup", {
        method: "POST",
        body: JSON.stringify({
          fullName: form.fullName, organizationName: form.organizationName,
          email: form.email, password: form.password,
        }),
      });
      onDone();
    } catch (err) { setError(err instanceof Error ? err.message : "Đã xảy ra lỗi"); }
    finally { setBusy(false); }
  }
  const input = "w-full rounded-lg border border-slate-300 bg-white px-3 py-2 dark:border-slate-700 dark:bg-slate-900";
  return (
    <main className="mx-auto flex min-h-[70vh] max-w-md flex-col justify-center px-4">
      <h1 className="mb-1 text-2xl font-bold">Thiết lập lần đầu</h1>
      <p className="mb-6 text-slate-500">
        Bản Windows chạy ngay trên máy của bạn, không cần VPS. Tạo tài khoản quản trị để bắt đầu —
        dữ liệu nằm trên máy này, máy tắt thì bài hẹn giờ sẽ đăng bù khi mở app.
      </p>
      <form onSubmit={submit} className="space-y-3 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <label className="block text-sm">Họ tên của bạn<input required className={input} value={form.fullName} onChange={set("fullName")} /></label>
        <label className="block text-sm">Tên thương hiệu / tổ chức<input required className={input} value={form.organizationName} onChange={set("organizationName")} /></label>
        <label className="block text-sm">Email đăng nhập<input required type="email" className={input} value={form.email} onChange={set("email")} /></label>
        <label className="block text-sm">Mật khẩu (ít nhất 10 ký tự, có chữ và số)
          <input required type="password" minLength={10} className={input} value={form.password} onChange={set("password")} /></label>
        <label className="block text-sm">Nhập lại mật khẩu<input required type="password" className={input} value={form.confirm} onChange={set("confirm")} /></label>
        {error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-900/30 dark:text-red-200">{error}</p>}
        <button disabled={busy} className="w-full rounded-lg bg-brand-500 py-2 font-semibold text-white hover:bg-brand-600 disabled:opacity-60">
          {busy ? "Đang tạo…" : "Tạo tài khoản quản trị"}
        </button>
      </form>
      <p className="mt-4 text-center text-xs text-slate-400">
        Không bao giờ nhập mật khẩu Facebook vào ứng dụng này. Kết nối Fanpage dùng OAuth chính thức của Meta.
      </p>
    </main>
  );
}
