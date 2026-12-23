export declare const UPDATE_MANIFEST_URL = "https://raw.githubusercontent.com/duckayvo/ai-social-media-automation/main/update/manifest.json";
export declare const UPDATE_PAYLOAD_BASE_URL = "https://raw.githubusercontent.com/duckayvo/ai-social-media-automation/main/update/payload/";
export declare const RESTART_EXIT_CODE = 42;
export interface UpdateManifestFile {
    path: string;
    sha256: string;
    size: number;
}
export interface UpdateManifest {
    version: string;
    minShellVersion: string;
    notes: string;
    depsFingerprint: string;
    files: UpdateManifestFile[];
}
/** Version của code đang chạy: package.json cạnh dist (bản đóng gói hoặc
 *  override — payload mang theo backend/package.json của bản mới). */
export declare function currentAppVersion(): string;
/** So sánh semver x.y.z: âm nếu a<b, 0 nếu bằng, dương nếu a>b. */
export declare function compareVersions(a: string, b: string): number;
/** Đường dẫn payload an toàn: chỉ backend/ hoặc frontend/, không thoát thư
 *  mục, không node_modules, không tệp dữ liệu/bí mật. */
export declare function isSafePayloadPath(p: string): boolean;
export declare function parseManifest(raw: unknown): UpdateManifest;
export declare function sha256Hex(data: Buffer | string): string;
/** Dấu vân tay thư viện+schema của bản đang chạy/đóng gói: payload khác dấu
 *  này nghĩa là đổi dependencies hoặc schema DB → cần bộ cài mới. */
export declare function depsFingerprintOf(backendDir: string): string;
export interface UpdateCheckResult {
    currentVersion: string;
    shellVersion: string;
    latestVersion: string | null;
    updateAvailable: boolean;
    requiresInstaller: boolean;
    requiresInstallerReason: string | null;
    notes: string;
    failedVersion: string | null;
}
export declare function evaluateManifest(manifest: UpdateManifest, opts: {
    currentVersion: string;
    shellVersion: string;
    currentDepsFingerprint: string;
    failedVersion?: string | null;
}): UpdateCheckResult;
export type FetchFile = (url: string) => Promise<Buffer>;
export declare const httpsFetchFile: FetchFile;
export declare function fetchManifest(fetchFile?: FetchFile): Promise<UpdateManifest>;
/** Xoá cây thư mục an toàn: gỡ junction/symlink node_modules trước, không
 *  bao giờ xoá xuyên qua junction vào node_modules đóng gói. */
export declare function safeRemoveTree(dir: string): void;
export interface ApplyResult {
    version: string;
    downloadedFiles: number;
    reusedFiles: number;
    previousVersion: string | null;
}
export declare function overrideVersion(appDataDir: string): string | null;
export declare function previousOverrideVersion(appDataDir: string): string | null;
export declare function lastFailedUpdateVersion(appDataDir: string): string | null;
/** Tải + kiểm SHA-256 + staging + hoán đổi nguyên tử vào app-override.
 *  Tệp không đổi (hash khớp bản override/bản đóng gói) được sao chép tại chỗ,
 *  không tải lại. Thất bại bất kỳ bước nào: override hiện tại nguyên vẹn. */
export declare function applyUpdate(opts: {
    appDataDir: string;
    manifest: UpdateManifest;
    fetchFile?: FetchFile;
    bundledBackendDir?: string;
    bundledFrontendDir?: string;
}): Promise<ApplyResult>;
/** Quay lui thủ công: hoán đổi override <-> prev. Trả version sau quay lui
 *  (null = về bản đóng gói trong bộ cài). */
export declare function rollbackUpdate(appDataDir: string): {
    version: string | null;
};
/** Sao chép payload đã stage sang override khi cần (dùng trong test). */
export declare function copyTree(src: string, dest: string): void;
