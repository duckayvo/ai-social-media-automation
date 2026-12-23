// Phase 3 — strict media upload validation (pure, unit-tested).
// Allowlist by extension AND MIME AND magic bytes: a renamed executable or
// script fails the magic-byte check even if its name/MIME look like an image.
import { ValidationError } from "../posts/postValidation.js";

export const IMAGE_EXTENSIONS: Record<string, string> = {
  jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png",
  webp: "image/webp", gif: "image/gif",
};
export const VIDEO_EXTENSIONS: Record<string, string> = {
  mp4: "video/mp4", mov: "video/quicktime",
};

export interface MediaLimits { maxImageBytes: number; maxVideoBytes: number }
export function mediaLimitsFromEnv(env: Record<string, string | undefined> = process.env): MediaLimits {
  const mb = (v: string | undefined, fallback: number) => {
    const n = Number(v);
    return Number.isFinite(n) && n > 0 ? Math.floor(n * 1024 * 1024) : fallback;
  };
  return {
    maxImageBytes: mb(env.MEDIA_MAX_IMAGE_MB, 10 * 1024 * 1024),
    maxVideoBytes: mb(env.MEDIA_MAX_VIDEO_MB, 200 * 1024 * 1024),
  };
}

export interface ValidatedMedia {
  mediaType: "IMAGE" | "VIDEO";
  extension: string;
  mimeType: string;
  width: number | null;
  height: number | null;
}

function sniffKind(buf: Buffer): string | null {
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "jpeg";
  if (buf.length >= 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "png";
  if (buf.length >= 6 && (buf.subarray(0, 6).toString("ascii") === "GIF87a" || buf.subarray(0, 6).toString("ascii") === "GIF89a")) return "gif";
  if (buf.length >= 12 && buf.subarray(0, 4).toString("ascii") === "RIFF" && buf.subarray(8, 12).toString("ascii") === "WEBP") return "webp";
  // ISO-BMFF (mp4/mov): bytes 4..8 = "ftyp"
  if (buf.length >= 12 && buf.subarray(4, 8).toString("ascii") === "ftyp") return "bmff";
  return null;
}

function imageDimensions(kind: string, buf: Buffer): { width: number | null; height: number | null } {
  try {
    if (kind === "png" && buf.length >= 24) {
      return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
    }
    if (kind === "gif" && buf.length >= 10) {
      return { width: buf.readUInt16LE(6), height: buf.readUInt16LE(8) };
    }
    if (kind === "jpeg") {
      let offset = 2;
      while (offset + 9 < buf.length) {
        if (buf[offset] !== 0xff) { offset += 1; continue; }
        const marker = buf[offset + 1];
        const length = buf.readUInt16BE(offset + 2);
        if (marker >= 0xc0 && marker <= 0xc3) {
          return { height: buf.readUInt16BE(offset + 5), width: buf.readUInt16BE(offset + 7) };
        }
        offset += 2 + length;
      }
    }
    if (kind === "webp" && buf.length >= 30) {
      const chunk = buf.subarray(12, 16).toString("ascii");
      if (chunk === "VP8X") {
        return {
          width: 1 + (buf[24] | (buf[25] << 8) | (buf[26] << 16)),
          height: 1 + (buf[27] | (buf[28] << 8) | (buf[29] << 16)),
        };
      }
      if (chunk === "VP8L" && buf.length >= 25) {
        const bits = buf.readUInt32LE(21);
        return { width: 1 + (bits & 0x3fff), height: 1 + ((bits >> 14) & 0x3fff) };
      }
      if (chunk === "VP8 " && buf.length >= 30) {
        return { width: buf.readUInt16LE(26) & 0x3fff, height: buf.readUInt16LE(28) & 0x3fff };
      }
    }
  } catch { /* dimensions are best-effort metadata */ }
  return { width: null, height: null };
}

export function validateMediaUpload(input: {
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  head: Buffer; // first bytes of the file (whole buffer in our raw-body upload)
  limits: MediaLimits;
}): ValidatedMedia {
  const fileName = (input.fileName ?? "").trim();
  const extension = fileName.includes(".") ? fileName.split(".").pop()!.toLowerCase() : "";
  const isImage = extension in IMAGE_EXTENSIONS;
  const isVideo = extension in VIDEO_EXTENSIONS;
  if (!isImage && !isVideo) {
    throw new ValidationError(
      "Định dạng tệp không được phép. Chỉ nhận ảnh jpg/png/webp/gif và video mp4/mov.",
    );
  }
  const expectedMime = isImage ? IMAGE_EXTENSIONS[extension] : VIDEO_EXTENSIONS[extension];
  const declaredMime = (input.mimeType ?? "").split(";")[0].trim().toLowerCase();
  if (declaredMime && declaredMime !== expectedMime && declaredMime !== "application/octet-stream") {
    throw new ValidationError("Loại tệp khai báo không khớp với đuôi tệp ." + extension);
  }
  if (!input.sizeBytes || input.sizeBytes <= 0) throw new ValidationError("Tệp tải lên trống");
  const limit = isImage ? input.limits.maxImageBytes : input.limits.maxVideoBytes;
  if (input.sizeBytes > limit) {
    throw new ValidationError(
      (isImage ? "Ảnh" : "Video") + " vượt quá dung lượng tối đa " +
      Math.round(limit / 1024 / 1024) + " MB",
    );
  }
  const kind = sniffKind(input.head);
  const expectedKind = extension === "jpg" || extension === "jpeg" ? "jpeg"
    : isVideo ? "bmff" : extension;
  if (kind !== expectedKind) {
    throw new ValidationError(
      "Nội dung tệp không đúng định dạng ." + extension +
      " (kiểm tra chữ ký tệp thất bại). Tệp thực thi/script bị từ chối.",
    );
  }
  const dims = isImage ? imageDimensions(kind, input.head) : { width: null, height: null };
  return {
    mediaType: isImage ? "IMAGE" : "VIDEO",
    extension,
    mimeType: expectedMime,
    width: dims.width,
    height: dims.height,
  };
}

// Safe display/storage naming: strip paths and dangerous characters.
export function sanitizeFileName(fileName: string): string {
  const base = (fileName ?? "").split(/[\\/]/).pop() ?? "tep";
  const cleaned = base.replace(/[^\p{L}\p{N}._-]+/gu, "-").replace(/^-+|-+$/g, "").slice(0, 180);
  return cleaned || "tep";
}
