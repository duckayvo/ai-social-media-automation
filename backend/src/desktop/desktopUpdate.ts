// Cập nhật tự động trong app (kiểu P-Care Auto) cho bản Windows.
//
// Payload cập nhật = lớp tính năng (backend/dist + frontend/dist + prisma
// init/migrations), KHÔNG gồm vỏ Tauri/Node sidecar/node_modules. Payload
// nằm công khai trong repo GitHub (update/manifest.json + update/payload/),
// app tải qua HTTPS, kiểm SHA-256 từng tệp, staging trong app-data rồi hoán
// đổi nguyên tử vào app-data/app-override. Vỏ app ưu tiên chạy override khi
// version mới hơn bản đóng gói; node_modules dùng chung bản đóng gói qua
// junction do vỏ tạo. Đổi thư viện/schema DB (depsFingerprint khác) hoặc vỏ
// app thì vẫn cần bộ cài mới — manifest khai rõ, app chặn áp dụng tại chỗ.
// Dữ liệu/token/media trong app-data không bao giờ bị đụng tới.
import { createHash } from "node:crypto";
import {
  cpSync, existsSync, lstatSync, mkdirSync, readFileSync, renameSync,
  rmSync, unlinkSync, writeFileSync,
} from "node:fs";
import { dirname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

export const UPDATE_MANIFEST_URL =
  "https://raw.githubusercontent.com/duckayvo/ai-social-media-automation/main/update/manifest.json";
export const UPDATE_PAYLOAD_BASE_URL =
  "https://raw.githubusercontent.com/duckayvo/ai-social-media-automation/main/update/payload/";
export const RESTART_EXIT_CODE = 42;
const MAX_FILE_BYTES = 10 * 1024 * 1024;
const MAX_TOTAL_BYTES = 30 * 1024 * 1024;
const MAX_FILES = 2000;

export interface UpdateManifestFile { path: string; sha256: string; size: number }
export interface UpdateManifest {
  version: string;
  minShellVersion: string;
  notes: string;
  depsFingerprint: string;
  files: UpdateManifestFile[];
}

/** Version của code đang chạy: package.json cạnh dist (bản đóng gói hoặc
 *  override — payload mang theo backend/package.json của bản mới). */
export function currentAppVersion(): string {
  try {
    const here = dirname(fileURLToPath(import.meta.url)); // .../backend/{src,dist}/desktop
    const pkg = JSON.parse(readFileSync(join(here, "..", "..", "package.json"), "utf8")) as { version?: string };
    if (pkg.version && /^\d+\.\d+\.\d+$/.test(pkg.version)) return pkg.version;
  } catch { /* rơi xuống mặc định */ }
  return "0.9.1";
}

/** So sánh semver x.y.z: âm nếu a<b, 0 nếu bằng, dương nếu a>b. */
export function compareVersions(a: string, b: string): number {
  const pa = a.split(".").map((n) => Number.parseInt(n, 10) || 0);
  const pb = b.split(".").map((n) => Number.parseInt(n, 10) || 0);
  for (let i = 0; i < 3; i++) {
    if ((pa[i] ?? 0) !== (pb[i] ?? 0)) return (pa[i] ?? 0) - (pb[i] ?? 0);
  }
  return 0;
}

const VERSION_RE = /^\d+\.\d+\.\d+$/;
const SHA256_RE = /^[0-9a-f]{64}$/;

/** Đường dẫn payload an toàn: chỉ backend/ hoặc frontend/, không thoát thư
 *  mục, không node_modules, không tệp dữ liệu/bí mật. */
export function isSafePayloadPath(p: string): boolean {
  if (!p || p.length > 300 || p.includes("\\") || p.includes("\0")) return false;
  if (p.startsWith("/") || /^[A-Za-z]:/.test(p)) return false;
  const parts = p.split("/");
  if (parts.some((part) => part === "" || part === "." || part === "..")) return false;
  if (parts[0] !== "backend" && parts[0] !== "frontend") return false;
  if (parts.includes("node_modules")) return false;
  const base = parts[parts.length - 1]!.toLowerCase();
  if (["app.db", "secrets.json", "settings.json", ".env"].includes(base)) return false;
  return true;
}

export function parseManifest(raw: unknown): UpdateManifest {
  if (!raw || typeof raw !== "object") throw new Error("Manifest cập nhật không hợp lệ");
  const m = raw as Record<string, unknown>;
  if (typeof m.version !== "string" || !VERSION_RE.test(m.version)) {
    throw new Error("Manifest cập nhật thiếu version hợp lệ");
  }
  if (!Array.isArray(m.files) || m.files.length === 0 || m.files.length > MAX_FILES) {
    throw new Error("Manifest cập nhật có danh sách tệp không hợp lệ");
  }
  let total = 0;
  const files: UpdateManifestFile[] = m.files.map((entry) => {
    const f = entry as Record<string, unknown>;
    if (typeof f.path !== "string" || !isSafePayloadPath(f.path)) {
      throw new Error("Manifest chứa đường dẫn không an toàn: " + String(f.path));
    }
    if (typeof f.sha256 !== "string" || !SHA256_RE.test(f.sha256)) {
      throw new Error("Manifest chứa SHA-256 không hợp lệ: " + f.path);
    }
    if (typeof f.size !== "number" || !Number.isInteger(f.size) || f.size < 0 || f.size > MAX_FILE_BYTES) {
      throw new Error("Manifest chứa kích thước tệp không hợp lệ: " + f.path);
    }
    total += f.size;
    return { path: f.path, sha256: f.sha256, size: f.size };
  });
  if (total > MAX_TOTAL_BYTES) throw new Error("Gói cập nhật quá lớn");
  const seen = new Set<string>();
  for (const f of files) {
    if (seen.has(f.path)) throw new Error("Manifest chứa tệp trùng: " + f.path);
    seen.add(f.path);
  }
  return {
    version: m.version,
    minShellVersion: typeof m.minShellVersion === "string" && VERSION_RE.test(m.minShellVersion)
      ? m.minShellVersion : "0.0.0",
    notes: typeof m.notes === "string" ? m.notes.slice(0, 2000) : "",
    depsFingerprint: typeof m.depsFingerprint === "string" ? m.depsFingerprint : "",
    files,
  };
}

export function sha256Hex(data: Buffer | string): string {
  return createHash("sha256").update(data).digest("hex");
}

/** Dấu vân tay thư viện+schema của bản đang chạy/đóng gói: payload khác dấu
 *  này nghĩa là đổi dependencies hoặc schema DB → cần bộ cài mới. */
export function depsFingerprintOf(backendDir: string): string {
  try {
    const pkg = JSON.parse(readFileSync(join(backendDir, "package.json"), "utf8")) as {
      dependencies?: Record<string, string>;
    };
    let schema = "";
    try { schema = readFileSync(join(backendDir, "prisma", "schema.sqlite.prisma"), "utf8"); } catch { /* bản đóng gói có thể không kèm */ }
    return sha256Hex(JSON.stringify(pkg.dependencies ?? {}) + "\n" + schema);
  } catch {
    return "";
  }
}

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

export function evaluateManifest(
  manifest: UpdateManifest,
  opts: { currentVersion: string; shellVersion: string; currentDepsFingerprint: string; failedVersion?: string | null },
): UpdateCheckResult {
  const newer = compareVersions(manifest.version, opts.currentVersion) > 0;
  let reason: string | null = null;
  if (newer && compareVersions(opts.shellVersion, manifest.minShellVersion) < 0) {
    reason = "Bản mới cần vỏ app mới hơn (tối thiểu " + manifest.minShellVersion +
      "). Hãy cài bộ cài mới một lần, dữ liệu giữ nguyên.";
  } else if (newer && manifest.depsFingerprint && opts.currentDepsFingerprint &&
      manifest.depsFingerprint !== opts.currentDepsFingerprint) {
    reason = "Bản mới thay đổi thư viện hoặc cấu trúc dữ liệu nên cần cài bộ cài mới một lần, dữ liệu giữ nguyên.";
  }
  return {
    currentVersion: opts.currentVersion,
    shellVersion: opts.shellVersion,
    latestVersion: manifest.version,
    updateAvailable: newer,
    requiresInstaller: newer && reason !== null,
    requiresInstallerReason: reason,
    notes: manifest.notes,
    failedVersion: opts.failedVersion ?? null,
  };
}

export type FetchFile = (url: string) => Promise<Buffer>;

export const httpsFetchFile: FetchFile = async (url) => {
  if (!url.startsWith("https://raw.githubusercontent.com/duckayvo/ai-social-media-automation/")) {
    throw new Error("Địa chỉ tải cập nhật không thuộc kho chính thức");
  }
  const res = await fetch(url, { signal: AbortSignal.timeout(60_000) });
  if (!res.ok) throw new Error("Không tải được tệp cập nhật (HTTP " + res.status + ")");
  return Buffer.from(await res.arrayBuffer());
};

export async function fetchManifest(fetchFile: FetchFile = httpsFetchFile): Promise<UpdateManifest> {
  const data = await fetchFile(UPDATE_MANIFEST_URL);
  return parseManifest(JSON.parse(data.toString("utf8")) as unknown);
}

/** Xoá cây thư mục an toàn: gỡ junction/symlink node_modules trước, không
 *  bao giờ xoá xuyên qua junction vào node_modules đóng gói. */
export function safeRemoveTree(dir: string): void {
  if (!existsSync(dir)) return;
  const junction = join(dir, "backend", "node_modules");
  try {
    if (lstatSync(junction).isSymbolicLink()) unlinkSync(junction);
  } catch { /* không có junction */ }
  rmSync(dir, { recursive: true, force: true });
}

export interface ApplyResult {
  version: string;
  downloadedFiles: number;
  reusedFiles: number;
  previousVersion: string | null;
}

function readOverrideVersion(overrideDir: string): string | null {
  try {
    const raw = JSON.parse(readFileSync(join(overrideDir, "version.json"), "utf8")) as { version?: string };
    return raw.version && VERSION_RE.test(raw.version) ? raw.version : null;
  } catch { return null; }
}

export function overrideVersion(appDataDir: string): string | null {
  return readOverrideVersion(join(appDataDir, "app-override"));
}

export function previousOverrideVersion(appDataDir: string): string | null {
  return readOverrideVersion(join(appDataDir, "app-override-prev"));
}

export function lastFailedUpdateVersion(appDataDir: string): string | null {
  try {
    const raw = JSON.parse(
      readFileSync(join(appDataDir, "updates", "last-failed.json"), "utf8")) as { version?: string };
    return raw.version && VERSION_RE.test(raw.version) ? raw.version : null;
  } catch { return null; }
}

/** Tải + kiểm SHA-256 + staging + hoán đổi nguyên tử vào app-override.
 *  Tệp không đổi (hash khớp bản override/bản đóng gói) được sao chép tại chỗ,
 *  không tải lại. Thất bại bất kỳ bước nào: override hiện tại nguyên vẹn. */
export async function applyUpdate(opts: {
  appDataDir: string;
  manifest: UpdateManifest;
  fetchFile?: FetchFile;
  bundledBackendDir?: string;
  bundledFrontendDir?: string;
}): Promise<ApplyResult> {
  const { appDataDir, manifest } = opts;
  const fetchFile = opts.fetchFile ?? httpsFetchFile;
  const overrideDir = join(appDataDir, "app-override");
  const prevDir = join(appDataDir, "app-override-prev");
  const stagingDir = join(appDataDir, "updates", "staging");
  const previousVersion = readOverrideVersion(overrideDir);
  safeRemoveTree(stagingDir);
  mkdirSync(stagingDir, { recursive: true });
  let downloaded = 0;
  let reused = 0;
  try {
    for (const file of manifest.files) {
      const dest = join(stagingDir, ...file.path.split("/"));
      if (!resolve(dest).startsWith(resolve(stagingDir) + sep)) {
        throw new Error("Đường dẫn cập nhật thoát thư mục staging: " + file.path);
      }
      mkdirSync(dirname(dest), { recursive: true });
      // Tái sử dụng tệp tại chỗ nếu hash đã khớp (override hiện tại hoặc bản đóng gói).
      const localCandidates = [join(overrideDir, ...file.path.split("/"))];
      if (file.path.startsWith("backend/") && opts.bundledBackendDir) {
        localCandidates.push(join(opts.bundledBackendDir, ...file.path.slice("backend/".length).split("/")));
      }
      if (file.path.startsWith("frontend/") && opts.bundledFrontendDir) {
        localCandidates.push(join(opts.bundledFrontendDir, ...file.path.slice("frontend/".length).split("/")));
      }
      let placed = false;
      for (const candidate of localCandidates) {
        try {
          const data = readFileSync(candidate);
          if (data.length === file.size && sha256Hex(data) === file.sha256) {
            writeFileSync(dest, data);
            reused++;
            placed = true;
            break;
          }
        } catch { /* thử nguồn tiếp theo */ }
      }
      if (placed) continue;
      const data = await fetchFile(UPDATE_PAYLOAD_BASE_URL + file.path);
      if (data.length !== file.size) {
        throw new Error("Tệp cập nhật sai kích thước: " + file.path);
      }
      if (sha256Hex(data) !== file.sha256) {
        throw new Error("Tệp cập nhật không khớp SHA-256, đã huỷ cập nhật: " + file.path);
      }
      writeFileSync(dest, data);
      downloaded++;
    }
    writeFileSync(join(stagingDir, "version.json"), JSON.stringify({
      version: manifest.version,
      previousVersion,
      appliedAt: new Date().toISOString(),
    }, null, 2));
    // Hoán đổi: override hiện tại -> prev (để quay lui), staging -> override.
    safeRemoveTree(prevDir);
    if (existsSync(overrideDir)) renameSync(overrideDir, prevDir);
    try {
      renameSync(stagingDir, overrideDir);
    } catch (err) {
      if (existsSync(prevDir) && !existsSync(overrideDir)) renameSync(prevDir, overrideDir);
      throw err;
    }
  } catch (err) {
    safeRemoveTree(stagingDir);
    throw err;
  }
  return { version: manifest.version, downloadedFiles: downloaded, reusedFiles: reused, previousVersion };
}

/** Quay lui thủ công: hoán đổi override <-> prev. Trả version sau quay lui
 *  (null = về bản đóng gói trong bộ cài). */
export function rollbackUpdate(appDataDir: string): { version: string | null } {
  const overrideDir = join(appDataDir, "app-override");
  const prevDir = join(appDataDir, "app-override-prev");
  const holdingDir = join(appDataDir, "updates", "rollback-holding");
  if (!existsSync(prevDir) && !existsSync(overrideDir)) {
    throw new Error("Chưa có bản cập nhật nào để quay lui");
  }
  safeRemoveTree(holdingDir);
  mkdirSync(join(appDataDir, "updates"), { recursive: true });
  if (existsSync(overrideDir)) renameSync(overrideDir, holdingDir);
  if (existsSync(prevDir)) renameSync(prevDir, overrideDir);
  if (existsSync(holdingDir)) renameSync(holdingDir, prevDir);
  return { version: readOverrideVersion(overrideDir) };
}

/** Sao chép payload đã stage sang override khi cần (dùng trong test). */
export function copyTree(src: string, dest: string): void {
  cpSync(src, dest, { recursive: true });
}
