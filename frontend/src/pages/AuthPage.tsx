import { useState } from "react";
import { apiFetch } from "../lib/api";
export default function AuthPage({ onLoggedIn, desktop = false }: { onLoggedIn: () => void; desktop?: boolean }) {
  const [mode, setMode] = useState<"login" | "register">("login");
  const [form, setForm] = useState({ email: "", password: "", fullName: "", organizationName: "" });
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) => setForm({ ...form, [k]: e.target.value });
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setError(""); setNotice(""); setBusy(true);
    try {
      if (mode === "register") {
        await apiFetch("/api/auth/register", { method: "POST", body: JSON.stringify(form) });
        setNotice("Đăng ký thành công. Vui lòng đăng nhập."); setMode("login");
      } else {
        // Phase 8: backend đặt cookie phiên HttpOnly; frontend không giữ JWT.
        await apiFetch("/api/auth/login", {
          method: "POST", body: JSON.stringify({ email: form.email, password: form.password }),
        });
        onLoggedIn();
      }
    } catch (err) { setError(err instanceof Error ? err.message : "Đã xảy ra lỗi"); }
    finally { setBusy(false); }
  }
  const input = "w-full rounded-lg border border-slate-300 bg-white px-3 py-2 dark:border-slate-700 dark:bg-slate-900";
  return (
    <main className="mx-auto flex min-h-[70vh] max-w-md flex-col justify-center px-4">
      <h1 className="mb-1 text-2xl font-bold">AI Social Media Automation</h1>
      <p className="mb-6 text-slate-500">{mode === "login" ? "Đăng nhập để quản lý Fanpage và nội dung." : "Tạo tài khoản và tổ chức của bạn."}</p>
      <form onSubmit={submit} className="space-y-3 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        {mode === "register" && (<>
          <label className="block text-sm">Họ tên<input required className={input} value={form.fullName} onChange={set("fullName")} /></label>
          <label className="block text-sm">Tên tổ chức / doanh nghiệp<input required className={input} value={form.organizationName} onChange={set("organizationName")} /></label>
        </>)}
        <label className="block text-sm">Email<input required type="email" className={input} value={form.email} onChange={set("email")} /></label>
        <label className="block text-sm">Mật khẩu<input required type="password" minLength={8} className={input} value={form.password} onChange={set("password")} /></label>
        {error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-900/30 dark:text-red-200">{error}</p>}
        {notice && <p role="status" className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-200">{notice}</p>}
        <button disabled={busy} className="w-full rounded-lg bg-brand-500 py-2 font-semibold text-white hover:bg-brand-600 disabled:opacity-60">
          {busy ? "Đang xử lý…" : mode === "login" ? "Đăng nhập" : "Đăng ký"}
        </button>
        {!desktop && (
          <button type="button" className="w-full text-sm text-brand-600" onClick={() => setMode(mode === "login" ? "register" : "login")}>
            {mode === "login" ? "Chưa có tài khoản? Đăng ký" : "Đã có tài khoản? Đăng nhập"}
          </button>
        )}
      </form>
      <p className="mt-4 text-center text-xs text-slate-400">Không bao giờ nhập mật khẩu Facebook vào ứng dụng này. Kết nối Fanpage dùng OAuth chính thức của Meta (Phase 2).</p>
    </main>
  );
}
