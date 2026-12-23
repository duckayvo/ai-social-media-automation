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
interface UpdateCheck {
  currentVersion: string; latestVersion: string | null; updateAvailable: boolean;
  requiresInstaller: boolean; requiresInstallerReason: string | null;
  notes: string; failedVersion: string | null; previousVersion: string | null;
}

export default function SettingsPage() {
  const [desktop, setDesktop] = useState<boolean | null>(null);
  const [settings, setSettings] = useState<MaskedSettings | null>(null);
  const [redirectUri, setRedirectUri] = useState("");
  const [appDataDir, setAppDataDir] = useState("");
  const [form, setForm] = useState({ metaAppId: "", metaAppSecret: "", aiApiKey: "", aiModel: "", includeReadInsights: false });
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [version, setVersion] = useState("");
  const [update, setUpdate] = useState<UpdateCheck | null>(null);
  const [updateBusy, setUpdateBusy] = useState("");

  useEffect(() => {
    apiFetch<{ desktop: boolean; oauthRedirectUri: string; appDataDir: string | null; version?: string }>("/api/desktop/status")
      .then(async (s) => {
        setDesktop(s.desktop); setRedirectUri(s.oauthRedirectUri); setAppDataDir(s.appDataDir ?? ""); setVersion(s.version ?? "");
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
    setError(""); setUpdateBusy("Đang kiểm tra bản mới…");
    try {
      const data = await apiFetch<UpdateCheck>("/api/desktop/update/check");
      setUpdate(data); setVersion(data.currentVersion);
      setUpdateBusy(data.updateAvailable
        ? "Có bản mới " + data.latestVersion + (data.notes ? " — " + data.notes : "")
        : "App đang ở bản mới nhất (" + data.currentVersion + ").");
    } catch (err) {
      setUpdateBusy("");
      setError(err instanceof Error ? err.message : "Chưa kiểm tra được bản cập nhật");
    }
  }

  async function waitForRestart(expectedVersion: string) {
    // Backend khởi động lại với code mới; chờ version đúng bản đích rồi tải lại trang.
    let sawDown = false;
    for (let i = 0; i < 40; i++) {
      await new Promise((r) => setTimeout(r, 1500));
      try {
        const s = await apiFetch<{ version?: string }>("/api/desktop/status");
        if (expectedVersion && s.version === expectedVersion) { window.location.reload(); return; }
        if (!expectedVersion && sawDown && s.version) { window.location.reload(); return; }
      } catch { sawDown = true; /* backend đang khởi động lại */ }
    }
    setUpdateBusy("App đang khởi động lại lâu hơn thường lệ. Hãy đóng cửa sổ rồi mở lại từ khay hệ thống.");
  }

  async function applyUpdate() {
    setError(""); setUpdateBusy("Đang tải và kiểm tra bản cập nhật…");
    try {
      const data = await apiFetch<{ message: string; version: string; restarting: boolean }>(
        "/api/desktop/update/apply", { method: "POST", body: "{}" });
      setUpdateBusy(data.message);
      if (data.restarting) await waitForRestart(data.version);
    } catch (err) {
      setUpdateBusy("");
      setError(err instanceof Error ? err.message : "Cập nhật chưa thành công");
    }
  }

  async function rollbackUpdate() {
    setError(""); setUpdateBusy("Đang quay lui bản trước…");
    try {
      const data = await apiFetch<{ message: string; version: string | null; restarting: boolean }>(
        "/api/desktop/update/rollback", { method: "POST", body: "{}" });
      setUpdateBusy(data.message);
      if (data.restarting) await waitForRestart(data.version ?? "");
    } catch (err) {
      setUpdateBusy("");
      setError(err instanceof Error ? err.message : "Không quay lui được");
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
        <p className="text-slate-500">Phiên bản hiện tại: <strong>{version || "…"}</strong>.
          Cập nhật tính năng và sửa lỗi được áp dụng ngay trong app, không cần cài lại;
          dữ liệu, Fanpage đã kết nối và token giữ nguyên. Chỉ khi đổi vỏ app mới cần bộ cài mới.</p>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={checkUpdate}
            className="rounded-lg border border-slate-300 px-3 py-1.5 dark:border-slate-700">Kiểm tra bản cập nhật</button>
          {update?.updateAvailable && !update.requiresInstaller && (
            <button type="button" onClick={applyUpdate}
              className="rounded-lg bg-brand-500 px-3 py-1.5 font-semibold text-white hover:bg-brand-600">
              Cập nhật ngay lên {update.latestVersion}</button>
          )}
          {update?.previousVersion && (
            <button type="button" onClick={rollbackUpdate}
              className="rounded-lg border border-slate-300 px-3 py-1.5 dark:border-slate-700">
              Quay lui bản {update.previousVersion}</button>
          )}
        </div>
        {update?.requiresInstaller && update.requiresInstallerReason && (
          <p className="text-amber-600 dark:text-amber-300">{update.requiresInstallerReason}</p>
        )}
        {update?.failedVersion && update.updateAvailable && update.failedVersion === update.latestVersion && (
          <p className="text-amber-600 dark:text-amber-300">Bản {update.failedVersion} lần trước khởi động không thành công
            và app đã tự quay lui. Anh có thể thử cập nhật lại, hoặc báo em kiểm tra.</p>
        )}
        {updateBusy && <p role="status" className="text-slate-500">{updateBusy}</p>}
      </section>
    </form>
  );
}
