// Phase 3 — media storage abstraction.
//  - MEDIA_STORAGE=local (default, DEV ONLY, clearly labelled): files under
//    MEDIA_LOCAL_DIR on the backend disk.
//  - MEDIA_STORAGE=s3: any S3-compatible bucket (MinIO/AWS) via SigV4-signed
//    requests implemented with node:crypto — no extra dependency.
// Bucket/credentials are never exposed; files are served only through the
// authenticated GET /api/media/:id/file endpoint (org-checked), never by
// unrestricted path or public URL.
import { createHash, createHmac, randomUUID } from "node:crypto";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";

export type StorageProvider = "local" | "s3";
export interface StorageConfig {
  provider: StorageProvider;
  localDir: string;
  s3: { endpoint: string; region: string; bucket: string; accessKey: string; secretKey: string } | null;
}
export function storageConfigFromEnv(env: Record<string, string | undefined> = process.env): StorageConfig {
  const provider = (env.MEDIA_STORAGE ?? "local").toLowerCase() === "s3" ? "s3" : "local";
  const s3 = env.S3_ENDPOINT && env.S3_BUCKET && env.S3_ACCESS_KEY && env.S3_SECRET_KEY
    ? {
        endpoint: env.S3_ENDPOINT.replace(/\/$/, ""),
        region: env.S3_REGION ?? "us-east-1",
        bucket: env.S3_BUCKET,
        accessKey: env.S3_ACCESS_KEY,
        secretKey: env.S3_SECRET_KEY,
      }
    : null;
  return { provider, localDir: env.MEDIA_LOCAL_DIR ?? "./data/media", s3 };
}
export function storageReady(config: StorageConfig): { ready: boolean; messageVi: string } {
  if (config.provider === "s3" && !config.s3) {
    return { ready: false, messageVi: "Máy chủ chưa cấu hình lưu trữ S3 (S3_ENDPOINT/S3_BUCKET/S3_ACCESS_KEY/S3_SECRET_KEY). Xem DEPLOYMENT.md." };
  }
  return {
    ready: true,
    messageVi: config.provider === "local"
      ? "Đang lưu media trên đĩa máy chủ (chế độ phát triển) — production nên dùng S3-compatible storage."
      : "Đang lưu media trên S3-compatible storage.",
  };
}

export function buildStorageKey(organizationId: string, extension: string, now = new Date()): string {
  const yyyy = now.getUTCFullYear();
  const mm = String(now.getUTCMonth() + 1).padStart(2, "0");
  return organizationId + "/" + yyyy + "/" + mm + "/" + randomUUID() + "." + extension;
}

// --- local disk (dev fallback) ---
function localPath(config: StorageConfig, key: string): string {
  const root = path.resolve(config.localDir);
  const resolved = path.resolve(root, key);
  const cmp = (s: string) => process.platform === "win32" ? s.toLowerCase() : s; // Windows không phân biệt hoa/thường ổ đĩa
  if (!cmp(resolved).startsWith(cmp(root + path.sep))) throw new Error("Khoá lưu trữ không hợp lệ");
  return resolved;
}

// --- S3 SigV4 (path-style, works with MinIO and AWS) ---
function sha256Hex(data: Buffer | string): string {
  return createHash("sha256").update(data).digest("hex");
}
function hmac(key: Buffer | string, data: string): Buffer {
  return createHmac("sha256", key).update(data).digest();
}
export function signS3Request(input: {
  method: string; url: URL; region: string; accessKey: string; secretKey: string;
  payloadHash: string; now?: Date;
}): Record<string, string> {
  const now = input.now ?? new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, "");
  const dateStamp = amzDate.slice(0, 8);
  const headers: Record<string, string> = {
    host: input.url.host,
    "x-amz-content-sha256": input.payloadHash,
    "x-amz-date": amzDate,
  };
  const signedHeaders = Object.keys(headers).sort().join(";");
  const canonicalHeaders = Object.keys(headers).sort().map((k) => k + ":" + headers[k] + "\n").join("");
  const canonicalRequest = [
    input.method, input.url.pathname, input.url.searchParams.toString(),
    canonicalHeaders, signedHeaders, input.payloadHash,
  ].join("\n");
  const scope = dateStamp + "/" + input.region + "/s3/aws4_request";
  const stringToSign = ["AWS4-HMAC-SHA256", amzDate, scope, sha256Hex(canonicalRequest)].join("\n");
  const kDate = hmac("AWS4" + input.secretKey, dateStamp);
  const kRegion = hmac(kDate, input.region);
  const kService = hmac(kRegion, "s3");
  const kSigning = hmac(kService, "aws4_request");
  const signature = createHmac("sha256", kSigning).update(stringToSign).digest("hex");
  return {
    ...headers,
    authorization:
      "AWS4-HMAC-SHA256 Credential=" + input.accessKey + "/" + scope +
      ", SignedHeaders=" + signedHeaders + ", Signature=" + signature,
  };
}
function s3Url(config: StorageConfig, key: string): URL {
  const s3 = config.s3!;
  return new URL(s3.endpoint + "/" + s3.bucket + "/" + key.split("/").map(encodeURIComponent).join("/"));
}
async function s3Fetch(config: StorageConfig, method: string, key: string, body?: Buffer, contentType?: string): Promise<Response> {
  const s3 = config.s3!;
  const url = s3Url(config, key);
  const payload = body ?? Buffer.alloc(0);
  const headers = signS3Request({
    method, url, region: s3.region, accessKey: s3.accessKey, secretKey: s3.secretKey,
    payloadHash: sha256Hex(payload),
  });
  if (contentType) headers["content-type"] = contentType;
  return fetch(url, { method, headers, body: body ? new Uint8Array(body) : undefined });
}

export async function putObject(config: StorageConfig, key: string, body: Buffer, contentType: string): Promise<void> {
  if (config.provider === "local") {
    const filePath = localPath(config, key);
    await mkdir(path.dirname(filePath), { recursive: true });
    await writeFile(filePath, body);
    return;
  }
  const res = await s3Fetch(config, "PUT", key, body, contentType);
  if (!res.ok) throw new Error("Lưu tệp lên S3 thất bại (HTTP " + res.status + ")");
}
export async function getObject(config: StorageConfig, key: string): Promise<Buffer> {
  if (config.provider === "local") return readFile(localPath(config, key));
  const res = await s3Fetch(config, "GET", key);
  if (!res.ok) throw new Error("Đọc tệp từ S3 thất bại (HTTP " + res.status + ")");
  return Buffer.from(await res.arrayBuffer());
}
export async function deleteObject(config: StorageConfig, key: string): Promise<void> {
  if (config.provider === "local") {
    await rm(localPath(config, key), { force: true });
    return;
  }
  const res = await s3Fetch(config, "DELETE", key);
  if (!res.ok && res.status !== 404) throw new Error("Xoá tệp trên S3 thất bại (HTTP " + res.status + ")");
}
