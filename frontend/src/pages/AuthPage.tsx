import { useState } from "react";
import { apiFetch } from "../lib/api";
import DesktopUpdatePanel from "../components/DesktopUpdatePanel";
export default function AuthPage({ onLoggedIn, desktop = false, adminEmail = null }:
  { onLoggedIn: () => void; desktop?: boolean; adminEmail?: string | null }) {
  const [mode, setMode] = useState<"login" | "register">("login");
  const [form, setForm] = useState({ email: adminEmail ?? "", password: "", fullName: "", organizationName: "" });
  const [resetOpen, setResetOpen] = useState(false);
  const [reset, setReset] = useState({ code: "", newPassword: "" });
  const [resetInfo, setResetInfo] = useState("");
  const [resetBusy, setResetBusy] = useState(false);

  async function requestResetCode() {
    setError(""); setResetBusy(true);
    try {
      const data = await apiFetch<{ codeFile: string; message: string; adminEmail: string | null }>(
        "/api/desktop/admin-reset/request", { method: "POST", body: "{}" });
      setResetInfo(data.message + " Tệp mã: " + data.codeFile +
        (data.adminEmail ? " (tài khoản quản trị: " + data.adminEmail + ")" : ""));
    } catch (err) { setError(err instanceof Error ? err.message : "Đã xảy ra lỗi"); }
    finally { setResetBusy(false); }
  }

  async function confirmReset() {
    setError(""); setResetBusy(true);
    try {
      const data = await apiFetch<{ message: string; adminEmail: string }>(
        "/api/desktop/admin-reset/confirm",
        { method: "POST", body: JSON.stringify(reset) });
      setNotice(data.message);
      setForm((f) => ({ ...f, email: data.adminEmail, password: "" }));
      setReset({ code: "", newPassword: "" });
      setResetOpen(false); setResetInfo("");
    } catch (err) { setError(err instanceof Error ? err.message : "Đã xảy ra lỗi"); }
    finally { setResetBusy(false); }
  }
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
      {desktop && (
        <>
          <button type="button" onClick={() => setResetOpen(!resetOpen)}
            className="mt-3 w-full text-sm font-medium text-brand-600">
            Quên mật khẩu / Đặt lại tài khoản quản trị
          </button>
          {resetOpen && (
            <section className="mt-3 space-y-3 rounded-2xl border border-slate-200 bg-white p-4 text-sm shadow-sm dark:border-slate-800 dark:bg-slate-900">
              <p className="text-slate-500">
                App ghi mã 6 số vào một tệp trong thư mục dữ liệu trên chính máy này.
                Mở tệp đó, nhập mã cùng mật khẩu mới (ít nhất 10 ký tự, có chữ và số).
                Mã hết hạn sau 15 phút và chỉ dùng một lần.
              </p>
              <button type="button" disabled={resetBusy} onClick={requestResetCode}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 font-medium disabled:opacity-60 dark:border-slate-700">
                {resetBusy ? "Đang xử lý…" : "Lấy mã đặt lại (ghi vào tệp trên máy)"}
              </button>
              {resetInfo && <p role="status" className="break-all rounded-lg bg-emerald-50 px-3 py-2 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-200">{resetInfo}</p>}
              <label className="block">Mã 6 số
                <input inputMode="numeric" autoComplete="one-time-code" maxLength={6} className={input}
                  value={reset.code} onChange={(e) => setReset({ ...reset, code: e.target.value.replace(/\D/g, "") })} />
              </label>
              <label className="block">Mật khẩu mới
                <input type="password" minLength={10} className={input}
                  value={reset.newPassword} onChange={(e) => setReset({ ...reset, newPassword: e.target.value })} />
              </label>
              <button type="button" disabled={resetBusy || reset.code.length !== 6 || reset.newPassword.length < 10}
                onClick={confirmReset}
                className="w-full rounded-lg bg-brand-500 py-2 font-semibold text-white hover:bg-brand-600 disabled:opacity-60">
                Đặt lại mật khẩu quản trị
              </button>
            </section>
          )}
          <DesktopUpdatePanel />
        </>
      )}
      <p className="mt-4 text-center text-xs text-slate-400">Không bao giờ nhập mật khẩu Facebook vào ứng dụng này. Kết nối Fanpage dùng OAuth chính thức của Meta (Phase 2).</p>
    </main>
  );
}
