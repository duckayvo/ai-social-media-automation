// API client. Phase 8: phiên đăng nhập nằm trong cookie HttpOnly do backend
// đặt — JavaScript không đọc được JWT nữa. Mọi request ghi dữ liệu gửi kèm
// header X-CSRF-Token lấy từ cookie asma_csrf (double-submit).
// Không secret/token Facebook/AI nào ở frontend.
const LEGACY_TOKEN_KEY = "asma_session_token";
try { localStorage.removeItem(LEGACY_TOKEN_KEY); } catch { /* bỏ qua */ }

export function getCsrfToken(): string | null {
  const match = document.cookie.match(/(?:^|;\s*)asma_csrf=([^;]*)/);
  return match ? decodeURIComponent(match[1]) : null;
}

const MUTATING = new Set(["POST", "PUT", "PATCH", "DELETE"]);

function authHeaders(method: string, extra: Record<string, string> = {}): Record<string, string> {
  const csrf = getCsrfToken();
  return {
    ...extra,
    ...(MUTATING.has(method.toUpperCase()) && csrf ? { "X-CSRF-Token": csrf } : {}),
  };
}

export async function apiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const method = init.method ?? "GET";
  const res = await fetch(path, {
    ...init,
    method,
    credentials: "same-origin",
    headers: authHeaders(method, {
      "Content-Type": "application/json",
      ...((init.headers as Record<string, string>) ?? {}),
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const detail = (data as { errorDetail?: string }).errorDetail;
    throw new Error(((data as { error?: string }).error ?? "Đã xảy ra lỗi, vui lòng thử lại") +
      (detail ? "\nChi tiết kỹ thuật: " + detail : ""));
  }
  return data as T;
}

export async function apiLogout(): Promise<void> {
  await apiFetch("/api/auth/logout", { method: "POST", body: "{}" }).catch(() => undefined);
}

export type AppMode = "demo" | "development" | "production";
export const APP_MODE: AppMode = (import.meta.env.VITE_APP_MODE as AppMode) ?? "development";
export const MODE_LABEL: Record<AppMode, string> = {
  demo: "Chế độ Demo — dữ liệu minh hoạ, không kết nối Facebook thật",
  development: "Chế độ Development — chỉ tài khoản có vai trò trong Meta App mới kết nối được; chưa sẵn sàng production",
  production: "Chế độ Production — chỉ bật sau khi qua App Review và kiểm thử đăng bài thật",
};

// Raw-body media upload (Phase 3): file bytes as body, name in header.
export async function apiUpload<T>(path: string, file: File): Promise<T> {
  const res = await fetch(path, {
    method: "POST",
    credentials: "same-origin",
    headers: authHeaders("POST", {
      "Content-Type": file.type || "application/octet-stream",
      "X-File-Name": encodeURIComponent(file.name),
    }),
    body: file,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((data as { error?: string }).error ?? "Tải tệp lên thất bại");
  return data as T;
}
// Authenticated media preview: fetch as blob (cookie session) -> object URL.
export async function apiBlobUrl(path: string): Promise<string> {
  const res = await fetch(path, { credentials: "same-origin" });
  if (!res.ok) throw new Error("Không tải được tệp xem trước");
  return URL.createObjectURL(await res.blob());
}
// Authenticated file download (Phase 6 CSV export dùng cookie phiên).
export async function apiDownload(path: string, filename: string): Promise<void> {
  const res = await fetch(path, { credentials: "same-origin" });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error((data as { error?: string }).error ?? "Tải tệp xuống thất bại");
  }
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement("a");
  a.href = url; a.download = filename; a.click();
  URL.revokeObjectURL(url);
}
