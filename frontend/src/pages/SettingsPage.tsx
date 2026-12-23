import { useEffect, useState } from "react";
import { apiFetch } from "../lib/api";

// Cài đặt hệ thống. Bản Windows: nhập Meta App ID/Secret + khoá AI ngay
// trong app (lưu mã hoá trên máy, không hiển thị lại secret).
// Bản máy chủ: thông tin nằm trong .env nên màn hình này chỉ hướng dẫn.
interface MaskedSettings {
  metaAppId: string; metaAppSecretConfigured: boolean; metaAppSecretMasked: string | null;
  metaGraphApiVersion: string; includeReadInsights: boolean;
  aiApiKeyConfigured: boolean; aiApiKeyMasked: string | null; aiModel: string; aiBaseUrl: string;
}
const UPDATE_REPO = "duckayvo/ai-social-media-automation";

export default function SettingsPage() {
  const [desktop, setDesktop] = useState<boolean | null>(null);
  const [settings, setSettings] = useState<MaskedSettings | null>(null);
  const [redirectUri, setRedirectUri] = useState("");
  const [appDataDir, setAppDataDir] = useState("");
  const [form, setForm] = useState({ metaAppId: "", metaAppSecret: "", aiApiKey: "", aiModel: "", includeReadInsights: false });
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [updateInfo, setUpdateInfo] = useState("");

  useEffect(() => {
    apiFetch<{ desktop: boolean; oauthRedirectUri: string; appDataDir: string | null }>("/api/desktop/status")
      .then(async (s) => {
        setDesktop(s.desktop); setRedirectUri(s.oauthRedirectUri); setAppDataDir(s.appDataDir ?? "");
        const data = await apiFetch<{ settings: MaskedSettings }>("/api/desktop/settings");
        setSettings(data.settings);
        setForm((f) => ({ ...f, metaAppId: data.settings.metaAppId, aiModel: data.settings.aiModel,
          includeReadInsights: data.settings.includeReadInsights }));
      })
      .catch(() => setDesktop(false));
  }, []);

  async function save(e: React.FormEvent) {
    e.preventDefault(); setError(""); setMessage("");
    try {
      const data = await apiFetch<{ settings: MaskedSettings; message: string }>("/api/desktop/settings", {
        method: "PUT",
        body: JSON.stringify({
          metaAppId: form.metaAppId,
          ...(form.metaAppSecret ? { metaAppSecret: form.metaAppSecret } : {}),
          ...(form.aiApiKey ? { aiApiKey: form.aiApiKey } : {}),
          aiModel: form.aiModel, includeReadInsights: form.includeReadInsights,
        }),
      });
      setSettings(data.settings); setMessage(data.message);
      setForm((f) => ({ ...f, metaAppSecret: "", aiApiKey: "" }));
    } catch (err) { setError(err instanceof Error ? err.message : "Đã xảy ra lỗi"); }
  }

  async function checkUpdate() {
    setUpdateInfo("Đang kiểm tra bản mới trên GitHub…");
    try {
      const res = await fetch("https://api.github.com/repos/" + UPDATE_REPO + "/releases/latest");
      if (!res.ok) throw new Error("chưa có bản phát hành");
      const data = await res.json() as { tag_name?: string; html_url?: string };
      setUpdateInfo("Bản mới nhất trên GitHub: " + (data.tag_name ?? "?") +
        ". Tải bộ cài mới và cài đè lên bản cũ — dữ liệu và token giữ nguyên. " + (data.html_url ?? ""));
    } catch {
      setUpdateInfo("Chưa kiểm tra được bản mới (mạng hoặc kho GitHub " + UPDATE_REPO + " chưa có bản phát hành).");
    }
  }

  const input = "w-full rounded-lg border border-slate-300 bg-white px-3 py-2 dark:border-slate-700 dark:bg-slate-900";
  if (desktop === null) return <p className="mt-4 text-sm text-slate-500">Đang tải cài đặt…</p>;
  if (!desktop) {
    return (
      <div className="mt-4 space-y-2 text-sm text-slate-600 dark:text-slate-300">
        <p>Đây là bản máy chủ (VPS): Meta App ID/Secret và khoá AI nằm trong file <code>.env</code> trên máy chủ,
          không nhập qua giao diện. Xem hướng dẫn triển khai (DEPLOYMENT.md).</p>
        <p>Múi giờ mặc định: Asia/Ho_Chi_Minh.</p>
      </div>
    );
  }
  return (
    <form onSubmit={save} className="mt-4 max-w-xl space-y-4 text-sm">
      <section className="space-y-3 rounded-xl border border-slate-200 p-4 dark:border-slate-800">
        <h3 className="font-semibold">Kết nối Facebook (Meta App cá nhân của bạn)</h3>
        <p className="text-slate-500">
          Trong Meta App, mục Valid OAuth Redirect URIs, đăng ký nguyên văn địa chỉ này:
          <code className="mt-1 block break-all rounded bg-slate-100 px-2 py-1 dark:bg-slate-800">{redirectUri}</code>
        </p>
        <label className="block">Meta App ID
          <input className={input} value={form.metaAppId} inputMode="numeric"
            onChange={(e) => setForm({ ...form, metaAppId: e.target.value })} placeholder="Ví dụ: 123456789012345" /></label>
        <label className="block">Meta App Secret {settings?.metaAppSecretConfigured
          ? "(đã lưu " + settings.metaAppSecretMasked + " — để trống nếu không đổi)" : "(chưa nhập)"}
          <input type="password" className={input} value={form.metaAppSecret} autoComplete="off"
            onChange={(e) => setForm({ ...form, metaAppSecret: e.target.value })} placeholder="Chỉ nhập tại đây, không gửi qua chat" /></label>
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={form.includeReadInsights}
            onChange={(e) => setForm({ ...form, includeReadInsights: e.target.checked })} />
          Xin thêm quyền đọc số liệu chi tiết (read_insights) khi kết nối Fanpage
        </label>
      </section>
      <section className="space-y-3 rounded-xl border border-slate-200 p-4 dark:border-slate-800">
        <h3 className="font-semibold">AI tạo nội dung</h3>
        <label className="block">Khoá API AI {settings?.aiApiKeyConfigured
          ? "(đã lưu " + settings.aiApiKeyMasked + " — để trống nếu không đổi)" : "(chưa nhập)"}
          <input type="password" className={input} value={form.aiApiKey} autoComplete="off"
            onChange={(e) => setForm({ ...form, aiApiKey: e.target.value })} placeholder="Chỉ nhập tại đây, không gửi qua chat" /></label>
        <label className="block">Model AI (để trống dùng mặc định)
          <input className={input} value={form.aiModel}
            onChange={(e) => setForm({ ...form, aiModel: e.target.value })} placeholder="gpt-4o-mini" /></label>
      </section>
      {error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-red-700 dark:bg-red-900/30 dark:text-red-200">{error}</p>}
      {message && <p role="status" className="rounded-lg bg-emerald-50 px-3 py-2 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-200">{message}</p>}
      <button className="rounded-lg bg-brand-500 px-4 py-2 font-semibold text-white hover:bg-brand-600">Lưu cài đặt</button>
      <section className="space-y-2 rounded-xl border border-slate-200 p-4 dark:border-slate-800">
        <h3 className="font-semibold">Dữ liệu và cập nhật</h3>
        <p className="text-slate-500">Thư mục dữ liệu trên máy này: <code className="break-all">{appDataDir}</code>.
          Sao lưu = sao chép cả thư mục này khi đã thoát hẳn app.</p>
        <p className="text-slate-500">Đóng cửa sổ app vẫn chạy nền ở khay hệ thống để đăng bài đúng giờ.
          Muốn tắt hẳn: chuột phải biểu tượng khay hệ thống → Thoát hẳn. Tắt máy thì bài hẹn giờ đăng bù khi mở app.</p>
        <button type="button" onClick={checkUpdate}
          className="rounded-lg border border-slate-300 px-3 py-1.5 dark:border-slate-700">Kiểm tra bản cập nhật</button>
        {updateInfo && <p className="text-slate-500">{updateInfo}</p>}
      </section>
    </form>
  );
}
