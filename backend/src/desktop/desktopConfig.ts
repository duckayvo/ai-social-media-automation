// Bản Windows desktop (không VPS): mọi dữ liệu nằm trong thư mục app-data
// của người dùng. Module này thuần logic đường dẫn/cấu hình để test được
// trên mọi hệ điều hành; không đọc/ghi đĩa.
import path from "node:path";

export const DESKTOP_APP_NAME = "AI Social Media Automation";
/** Cổng cố định trên máy người dùng — Meta App đăng ký redirect URI theo cổng này. */
export const DESKTOP_PORT = 47821;
export const DESKTOP_BANNER_VI =
  "Bản Windows — chạy trên máy của bạn, không cần VPS. Máy tắt thì bài hẹn giờ sẽ đăng bù khi mở app.";

export function isDesktopMode(env: NodeJS.ProcessEnv = process.env): boolean {
  return (env.DESKTOP_MODE ?? "").trim().toLowerCase() === "true";
}

/** Trạng thái thiết lập lần đầu từ số người dùng trong DB.
 *  null = chưa đọc được DB: frontend phải hiện lỗi + thử lại, TUYỆT ĐỐI
 *  không rơi về màn hình đăng nhập (người dùng chưa có tài khoản sẽ bị
 *  khoá ngoài mà không hiểu vì sao). 0 = chưa thiết lập, hiện màn hình
 *  tạo tài khoản quản trị. >0 = đã thiết lập, hiện đăng nhập. */
export function desktopSetupState(userCount: number | null): {
  databaseReady: boolean; setupRequired: boolean;
} {
  if (userCount === null || !Number.isFinite(userCount) || userCount < 0) {
    return { databaseReady: false, setupRequired: false };
  }
  return { databaseReady: true, setupRequired: userCount === 0 };
}

export interface DesktopPaths {
  appDataDir: string;
  databaseFile: string;
  mediaDir: string;
  secretsFile: string;
  settingsFile: string;
  logFile: string;
}

/** Thư mục dữ liệu mặc định theo hệ điều hành (Windows: %APPDATA%). */
export function resolveAppDataDir(
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform,
  homedir = "",
): string {
  const override = (env.APP_DATA_DIR ?? "").trim();
  if (override) return override;
  if (platform === "win32") {
    const base = (env.APPDATA ?? "").trim() || path.win32.join(homedir, "AppData", "Roaming");
    return path.win32.join(base, DESKTOP_APP_NAME);
  }
  if (platform === "darwin") {
    return path.posix.join(homedir, "Library", "Application Support", DESKTOP_APP_NAME);
  }
  const base = (env.XDG_DATA_HOME ?? "").trim() || path.posix.join(homedir, ".local", "share");
  return path.posix.join(base, "ai-social-media-automation");
}

export function desktopPaths(appDataDir: string, platform: NodeJS.Platform = process.platform): DesktopPaths {
  const join = platform === "win32" ? path.win32.join : path.posix.join;
  return {
    appDataDir,
    databaseFile: join(appDataDir, "app.db"),
    mediaDir: join(appDataDir, "media"),
    secretsFile: join(appDataDir, "secrets.json"),
    settingsFile: join(appDataDir, "settings.json"),
    logFile: join(appDataDir, "app.log"),
  };
}

/** DATABASE_URL cho Prisma SQLite từ đường dẫn tuyệt đối (kể cả C:\...). */
export function sqliteDatabaseUrl(databaseFile: string): string {
  const normalized = databaseFile.replace(/\\/g, "/");
  if (/^[A-Za-z]:\//.test(normalized)) return "file:" + normalized; // Windows: file:C:/...
  return "file:" + (normalized.startsWith("/") ? normalized : "/" + normalized);
}

export function desktopPort(env: NodeJS.ProcessEnv = process.env): number {
  const raw = Number(env.DESKTOP_PORT ?? DESKTOP_PORT);
  return Number.isInteger(raw) && raw >= 1024 && raw <= 65535 ? raw : DESKTOP_PORT;
}

export function desktopBaseUrl(env: NodeJS.ProcessEnv = process.env): string {
  return "http://localhost:" + desktopPort(env);
}

/** Redirect URI nguyên văn để đăng ký trong Meta App của bản Windows. */
export function desktopOAuthRedirectUri(env: NodeJS.ProcessEnv = process.env): string {
  return desktopBaseUrl(env) + "/api/facebook/oauth/callback";
}
