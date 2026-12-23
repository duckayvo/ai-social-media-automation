export declare const DESKTOP_APP_NAME = "AI Social Media Automation";
/** Cổng cố định trên máy người dùng — Meta App đăng ký redirect URI theo cổng này. */
export declare const DESKTOP_PORT = 47821;
export declare const DESKTOP_BANNER_VI = "B\u1EA3n Windows \u2014 ch\u1EA1y tr\u00EAn m\u00E1y c\u1EE7a b\u1EA1n, kh\u00F4ng c\u1EA7n VPS. M\u00E1y t\u1EAFt th\u00EC b\u00E0i h\u1EB9n gi\u1EDD s\u1EBD \u0111\u0103ng b\u00F9 khi m\u1EDF app.";
export declare function isDesktopMode(env?: NodeJS.ProcessEnv): boolean;
/** Trạng thái thiết lập lần đầu từ số người dùng trong DB.
 *  null = chưa đọc được DB: frontend phải hiện lỗi + thử lại, TUYỆT ĐỐI
 *  không rơi về màn hình đăng nhập (người dùng chưa có tài khoản sẽ bị
 *  khoá ngoài mà không hiểu vì sao). 0 = chưa thiết lập, hiện màn hình
 *  tạo tài khoản quản trị. >0 = đã thiết lập, hiện đăng nhập. */
export declare function desktopSetupState(userCount: number | null): {
    databaseReady: boolean;
    setupRequired: boolean;
};
export interface DesktopPaths {
    appDataDir: string;
    databaseFile: string;
    mediaDir: string;
    secretsFile: string;
    settingsFile: string;
    logFile: string;
}
/** Thư mục dữ liệu mặc định theo hệ điều hành (Windows: %APPDATA%). */
export declare function resolveAppDataDir(env?: NodeJS.ProcessEnv, platform?: NodeJS.Platform, homedir?: string): string;
export declare function desktopPaths(appDataDir: string, platform?: NodeJS.Platform): DesktopPaths;
/** DATABASE_URL cho Prisma SQLite từ đường dẫn tuyệt đối (kể cả C:\...). */
export declare function sqliteDatabaseUrl(databaseFile: string): string;
export declare function desktopPort(env?: NodeJS.ProcessEnv): number;
export declare function desktopBaseUrl(env?: NodeJS.ProcessEnv): string;
/** Redirect URI nguyên văn để đăng ký trong Meta App của bản Windows. */
export declare function desktopOAuthRedirectUri(env?: NodeJS.ProcessEnv): string;
