import { useEffect, useState } from "react";
import ModeBanner from "./components/ModeBanner";
import AuthPage from "./pages/AuthPage";
import FanpagePage from "./pages/FanpagePage";
import PostsPage from "./pages/PostsPage";
import MediaPage from "./pages/MediaPage";
import AiPage from "./pages/AiPage";
import CalendarPage from "./pages/CalendarPage";
import AnalyticsPage from "./pages/AnalyticsPage";
import ActivityPage from "./pages/ActivityPage";
import NotificationBell from "./components/NotificationBell";
import { apiFetch, apiLogout } from "./lib/api";
import LegalPage, { type LegalKind } from "./pages/LegalPage";
import DesktopSetupPage from "./pages/DesktopSetupPage";
import SettingsPage from "./pages/SettingsPage";
import DesktopUpdatePanel from "./components/DesktopUpdatePanel";

interface DesktopStatus {
  bannerVi: string; setupRequired: boolean; overdueJobs: number;
  databaseReady?: boolean; adminEmail?: string | null; version?: string;
}

const NAV = [
  { key: "overview", label: "Tổng quan", phase: "Phase 1", desc: "Trạng thái hệ thống và các bước tiếp theo." },
  { key: "pages", label: "Quản lý Fanpage", phase: "Phase 2", desc: "Kết nối Fanpage qua OAuth chính thức của Meta, kiểm tra quyền CREATE_CONTENT, ngắt kết nối an toàn." },
  { key: "ai", label: "Tạo nội dung AI", phase: "Phase 4", desc: "Hồ sơ thương hiệu từng Page, sinh caption tiếng Việt 12 nhóm nội dung, kiểm tra claim, gợi ý lịch tuần/tháng. Nhập khoá AI trong Cài đặt hệ thống để sinh nội dung thật." },
  { key: "posts", label: "Quản lý bài viết", phase: "Phase 3", desc: "Soạn bài đa Fanpage, tuỳ biến từng Page, xem trước, đăng ngay hoặc lên lịch đăng thật qua Meta Graph API." },
  { key: "calendar", label: "Lịch đăng bài", phase: "Phase 5", desc: "Lịch ngày/tuần/tháng, đổi giờ/huỷ lịch, worker phía máy chủ đăng tự động đúng giờ, job thất bại thử lại được." },
  { key: "media", label: "Kho hình ảnh và video", phase: "Phase 3", desc: "Tải lên, tìm kiếm, đổi tên, xoá ảnh/video; kiểm tra định dạng và dung lượng chặt chẽ." },
  { key: "campaigns", label: "Chiến dịch nội dung", phase: "Phase 4", desc: "Gợi ý kế hoạch nội dung tuần/tháng cho từng Fanpage; lưu thành nháp rồi lên lịch đăng ở mục Quản lý bài viết." },
  { key: "analytics", label: "Phân tích hiệu quả", phase: "Phase 6", desc: "Số bài/tỉ lệ thành công từ hệ thống; tương tác và lượt xem chỉ hiện khi đã đồng bộ thật từ Meta — thiếu quyền thì ghi rõ chưa có dữ liệu, không bịa số." },
  { key: "logs", label: "Nhật ký hoạt động", phase: "Phase 6", desc: "Mọi thao tác trong tổ chức: thời gian, người dùng, Fanpage, hành động, kết quả và lỗi nếu có." },
  { key: "settings", label: "Cài đặt hệ thống", phase: "Windows", desc: "Bản Windows: nhập Meta App ID/Secret và khoá AI ngay trong app, xem thư mục dữ liệu, kiểm tra cập nhật." },
] as const;

export default function App() {
  const legalKind = ({ "/privacy": "privacy", "/terms": "terms", "/data-deletion": "data-deletion" } as Record<string, LegalKind>)[window.location.pathname];
  if (legalKind) return <LegalPage kind={legalKind} />;
  const [dark, setDark] = useState(false);
  const [active, setActive] = useState<string>("overview");
  const [loggedIn, setLoggedIn] = useState(false);
  const [checkingSession, setCheckingSession] = useState(true);
  // null = bản máy chủ (VPS); "loading" = đang kiểm tra; "error" = bản
  // Windows nhưng chưa đọc được trạng thái/DB — hiện lỗi + thử lại, không
  // âm thầm rơi về màn hình đăng nhập.
  const [desktop, setDesktop] = useState<DesktopStatus | null | "loading" | "error">("loading");
  const [desktopError, setDesktopError] = useState("");
  const loadDesktop = () => {
    setDesktop("loading");
    apiFetch<DesktopStatus>("/api/desktop/status")
      .then(setDesktop)
      .catch(async (err) => {
        // Phân biệt bản VPS (endpoint desktop 404) với bản Windows lỗi DB:
        // /api/health cho biết có phải desktop hay không.
        const health = await apiFetch<{ desktop?: boolean }>("/api/health").catch(() => null);
        if (health?.desktop) {
          setDesktopError(err instanceof Error ? err.message : "Chưa đọc được trạng thái app trên máy.");
          setDesktop("error");
        } else {
          setDesktop(null);
        }
      });
  };
  useEffect(loadDesktop, []);
  useEffect(() => {
    apiFetch("/api/auth/me").then(() => setLoggedIn(true)).catch(() => setLoggedIn(false))
      .finally(() => setCheckingSession(false));
  }, []);
  const [health, setHealth] = useState<string>("Đang kiểm tra máy chủ…");
  useEffect(() => { document.documentElement.classList.toggle("dark", dark); }, [dark]);
  useEffect(() => {
    apiFetch<{ status: string; mode: string; databaseConfigured: boolean }>("/api/health")
      .then((h) => setHealth("Máy chủ: " + h.status + " · Chế độ: " + h.mode + " · Cơ sở dữ liệu: " + (h.databaseConfigured ? "đã cấu hình" : "chưa cấu hình")))
      .catch(() => setHealth("Chưa kết nối được máy chủ backend (kiểm tra backend đang chạy ở cổng 4000)."));
  }, []);
  const current = NAV.find((n) => n.key === active) ?? NAV[0];
  return (
    <div className="min-h-screen">
      {desktop && desktop !== "loading" && desktop !== "error"
        ? <div role="status" className="bg-violet-100 px-4 py-2 text-center text-sm font-medium text-violet-900 dark:bg-violet-900/40 dark:text-violet-100">{desktop.bannerVi}</div>
        : desktop === null ? <ModeBanner /> : null}
      {desktop && desktop !== "loading" && desktop !== "error" && desktop.overdueJobs > 0 && (
        <div role="alert" className="bg-amber-100 px-4 py-2 text-center text-sm text-amber-900 dark:bg-amber-900/40 dark:text-amber-100">
          Có {desktop.overdueJobs} bài hẹn giờ bị quá hạn khi máy tắt/app đóng — hệ thống đang đăng bù ngay bây giờ.
        </div>
      )}
      <header className="flex items-center justify-between border-b border-slate-200 bg-white px-4 py-3 dark:border-slate-800 dark:bg-slate-900">
        <div>
          <p className="text-lg font-bold">AI Social Media Automation</p>
          <p className="text-xs text-slate-500">{health}</p>
        </div>
        <div className="flex gap-2">
          {loggedIn && <NotificationBell />}
          <button className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm dark:border-slate-700" onClick={() => setDark(!dark)}>
            {dark ? "Giao diện sáng" : "Giao diện tối"}
          </button>
          {loggedIn && (
            <button className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm dark:border-slate-700"
              onClick={async () => { await apiLogout(); setLoggedIn(false); }}>Đăng xuất</button>
          )}
        </div>
      </header>
      {checkingSession || desktop === "loading"
        ? <p className="px-4 py-10 text-center text-slate-500">Đang kiểm tra phiên đăng nhập…</p>
        : desktop === "error" && !loggedIn ? (
          <main className="mx-auto max-w-md px-4 py-10">
            <div role="alert" className="rounded-2xl border border-red-200 bg-red-50 p-5 text-sm text-red-800 dark:border-red-900 dark:bg-red-900/30 dark:text-red-200">
              <h1 className="mb-2 text-lg font-bold">Chưa mở được dữ liệu trên máy</h1>
              <p className="whitespace-pre-line">{desktopError}</p>
              <button onClick={loadDesktop}
                className="mt-4 rounded-lg bg-brand-500 px-4 py-2 font-semibold text-white hover:bg-brand-600">
                Thử lại
              </button>
            </div>
            <DesktopUpdatePanel />
          </main>
        )
        : desktop && desktop !== "error" && desktop.setupRequired && !loggedIn
          ? <DesktopSetupPage onDone={() => { setLoggedIn(true); setDesktop({ ...desktop, setupRequired: false }); }} />
          : !loggedIn ? (
            <AuthPage onLoggedIn={() => setLoggedIn(true)}
              desktop={Boolean(desktop && desktop !== "error")}
              adminEmail={desktop && desktop !== "error" ? desktop.adminEmail ?? null : null} />
          ) : (
        <div className="mx-auto flex max-w-7xl flex-col gap-4 px-4 py-4 md:flex-row">
          <nav aria-label="Điều hướng chính" className="flex gap-1 overflow-x-auto md:w-64 md:flex-col">
            {NAV.map((item) => (
              <button key={item.key} onClick={() => setActive(item.key)}
                className={"whitespace-nowrap rounded-lg px-3 py-2 text-left text-sm " +
                  (active === item.key ? "bg-brand-500 font-semibold text-white" : "hover:bg-slate-200 dark:hover:bg-slate-800")}>
                {item.label}
              </button>
            ))}
          </nav>
          <main className="flex-1 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900">
            <div className="mb-2 flex items-center gap-2">
              <h2 className="text-xl font-bold">{current.label}</h2>
              <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs dark:bg-slate-800">{current.phase}</span>
            </div>
            <p className="text-slate-600 dark:text-slate-300">{current.desc}</p>
            {active === "pages" && (
              <div className="mt-4"><FanpagePage /></div>
            )}
            {active === "posts" && (
              <div className="mt-4"><PostsPage /></div>
            )}
            {active === "calendar" && (
              <div className="mt-4"><CalendarPage /></div>
            )}
            {active === "media" && (
              <div className="mt-4"><MediaPage /></div>
            )}
            {active === "analytics" && <AnalyticsPage />}
            {active === "settings" && <SettingsPage />}
            {active === "logs" && <ActivityPage />}
            {active === "ai" && <AiPage />}
            {active === "campaigns" && <AiPage defaultTab="calendar" />}
            {active === "overview" && (
              <ul className="mt-4 list-disc space-y-1 pl-5 text-sm text-slate-600 dark:text-slate-300">
                <li>Phase 1 (nền tảng): đăng ký/đăng nhập, phân quyền, cách ly tổ chức, schema cơ sở dữ liệu, hàng đợi worker.</li>
                <li>Phase 2 (kết nối Meta) đã có code OAuth + quản lý Fanpage; cần Meta App ID/Secret nhập trong Cài đặt hệ thống (không gửi qua chat) để kết nối thật, và App Review để người ngoài app dùng được.</li>
                <li>Phase 3 (nội dung) đã có soạn bài đa Fanpage + kho media.</li>
                <li>Phase 5 (lịch đăng + đăng thật) đã có worker đăng qua Graph API, lịch ngày/tuần/tháng, lịch lặp, thử lại khi lỗi; cần Meta App + Fanpage kết nối đủ quyền để đăng thật.</li>
                <li>Phase 4 (AI) đã có hồ sơ thương hiệu, sinh caption 12 nhóm, kiểm tra claim, gợi ý lịch tuần/tháng; cần khoá AI nhập trong Cài đặt hệ thống (không gửi qua chat) để sinh nội dung thật.</li>
                <li>Phase 6 (phân tích) đã có báo cáo hiệu quả, đồng bộ số liệu Meta, xuất CSV, thông báo và nhật ký hoạt động; số liệu tương tác chỉ hiện sau khi đồng bộ thật.</li>
                <li>Phase 7 (bảo mật) đã rà soát + sửa lỗi, 138 test đạt. Phase 8 (triển khai) đã có Docker production + HTTPS tự động, sao lưu/khôi phục, trang chính sách/điều khoản/xoá dữ liệu cho App Review.</li>
                <li>Chưa sẵn sàng production cho tới khi kiểm thử đăng bài thật trên Fanpage test thành công.</li>
              </ul>
            )}
          </main>
        </div>
      )}
      <footer className="flex justify-center gap-4 px-4 py-6 text-xs text-slate-400">
        <a className="underline" href="/privacy">Chính sách quyền riêng tư</a>
        <a className="underline" href="/terms">Điều khoản sử dụng</a>
        <a className="underline" href="/data-deletion">Xoá dữ liệu</a>
      </footer>
    </div>
  );
}
