// Phase 3 — media library service. Organization-scoped; storageKey and
// credentials never leave the backend (DTO exposes only an authenticated
// download path).
import { createHash } from "node:crypto";
import { ValidationError } from "../posts/postValidation.js";
import { createNotification } from "../../utils/notify.js";
import { mediaLimitsFromEnv, sanitizeFileName, validateMediaUpload } from "./mediaValidation.js";
import {
  buildStorageKey, deleteObject, getObject, putObject,
  storageConfigFromEnv, storageReady, type StorageConfig,
} from "./mediaStorage.js";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = any;

export function mediaToDto(asset: Db): Db {
  return {
    id: asset.id,
    fileName: asset.fileName,
    folder: asset.folder,
    mediaType: asset.mediaType,
    mimeType: asset.mimeType,
    sizeBytes: Number(asset.sizeBytes),
    width: asset.width, height: asset.height, durationSec: asset.durationSec,
    brandTag: asset.brandTag, productTag: asset.productTag,
    tags: Array.isArray(asset.tags) ? asset.tags : [],
    campaignId: asset.campaignId,
    facebookPageId: asset.facebookPageId,
    storageProvider: asset.storageProvider,
    downloadPath: "/api/media/" + asset.id + "/file",
    createdAt: asset.createdAt ? new Date(asset.createdAt).toISOString() : null,
    updatedAt: asset.updatedAt ? new Date(asset.updatedAt).toISOString() : null,
  };
}

function cleanOptional(value: unknown, max: number): string | null {
  if (typeof value !== "string") return null;
  return value.trim().slice(0, max) || null;
}
function cleanTags(value: unknown): string[] {
  const list = Array.isArray(value) ? value
    : typeof value === "string" ? value.split(",") : [];
  return [...new Set(list.map((t) => String(t).trim()).filter(Boolean))].slice(0, 20)
    .map((t) => t.slice(0, 64));
}

export async function uploadMedia(db: Db, args: {
  organizationId: string; userId: string;
  fileName: string; mimeType: string; body: Buffer;
  folder?: unknown; tags?: unknown; brandTag?: unknown; productTag?: unknown;
  campaignId?: unknown; facebookPageId?: unknown;
  storage?: StorageConfig;
}) {
  const storage = args.storage ?? storageConfigFromEnv();
  const ready = storageReady(storage);
  if (!ready.ready) {
    const err = new ValidationError(ready.messageVi); err.status = 503; throw err;
  }
  const validated = validateMediaUpload({
    fileName: args.fileName, mimeType: args.mimeType,
    sizeBytes: args.body.length, head: args.body, limits: mediaLimitsFromEnv(),
  });
  const campaignId = cleanOptional(args.campaignId, 128);
  if (campaignId) {
    const campaign = await db.campaign.findFirst({
      where: { id: campaignId, organizationId: args.organizationId, deletedAt: null },
    });
    if (!campaign) throw new ValidationError("Chiến dịch không thuộc tổ chức của bạn");
  }
  const facebookPageId = cleanOptional(args.facebookPageId, 128);
  if (facebookPageId) {
    const page = await db.facebookPage.findFirst({
      where: { id: facebookPageId, organizationId: args.organizationId, deletedAt: null },
    });
    if (!page) throw new ValidationError("Fanpage liên kết không thuộc tổ chức của bạn");
  }
  const storageKey = buildStorageKey(args.organizationId, validated.extension);
  try {
    await putObject(storage, storageKey, args.body, validated.mimeType);
  } catch (err) {
    await createNotification(db, args.organizationId, "MEDIA_UPLOAD_FAILED",
      "Tải tệp media thất bại",
      "Không lưu được tệp \"" + sanitizeFileName(args.fileName) + "\" vào kho lưu trữ. Kiểm tra cấu hình lưu trữ rồi thử lại.",
      args.userId);
    throw err;
  }
  try {
    const asset = await db.mediaAsset.create({
      data: {
        organizationId: args.organizationId,
        folder: cleanOptional(args.folder, 200),
        fileName: sanitizeFileName(args.fileName),
        storageKey, mimeType: validated.mimeType, mediaType: validated.mediaType,
        sizeBytes: BigInt(args.body.length),
        width: validated.width, height: validated.height, durationSec: null,
        brandTag: cleanOptional(args.brandTag, 200),
        productTag: cleanOptional(args.productTag, 200),
        tags: cleanTags(args.tags),
        facebookPageId, campaignId,
        storageProvider: storage.provider,
        checksumSha256: createHash("sha256").update(args.body).digest("hex"),
        uploadedById: args.userId,
      },
    });
    await db.auditLog.create({ data: {
      organizationId: args.organizationId, userId: args.userId,
      action: "media.upload", status: "SUCCESS",
      details: { mediaId: asset.id, mediaType: asset.mediaType, sizeBytes: args.body.length },
    } });
    return { media: mediaToDto(asset), storageNoticeVi: ready.messageVi };
  } catch (err) {
    await deleteObject(storage, storageKey).catch(() => undefined); // no orphan objects
    await createNotification(db, args.organizationId, "MEDIA_UPLOAD_FAILED",
      "Tải tệp media thất bại",
      "Tệp \"" + sanitizeFileName(args.fileName) + "\" chưa được lưu vào kho media. Vui lòng thử lại.",
      args.userId);
    throw err;
  }
}

export async function listMedia(db: Db, args: {
  organizationId: string; search?: string; mediaType?: string; folder?: string;
  tag?: string; brandTag?: string; productTag?: string; campaignId?: string;
  page?: number; pageSize?: number;
}) {
  const page = Math.max(1, Math.floor(args.page ?? 1));
  const pageSize = Math.min(100, Math.max(1, Math.floor(args.pageSize ?? 40)));
  const where: Db = { organizationId: args.organizationId, deletedAt: null };
  if (args.mediaType === "IMAGE" || args.mediaType === "VIDEO") where.mediaType = args.mediaType;
  if (args.folder) where.folder = args.folder;
  if (args.brandTag) where.brandTag = args.brandTag;
  if (args.productTag) where.productTag = args.productTag;
  if (args.campaignId) where.campaignId = args.campaignId;
  if (args.search) where.fileName = { contains: args.search, mode: "insensitive" };
  let rows = await db.mediaAsset.findMany({
    where, orderBy: { createdAt: "desc" },
    ...(args.tag ? {} : { skip: (page - 1) * pageSize, take: pageSize }),
  });
  if (args.tag) {
    rows = rows.filter((r: Db) => Array.isArray(r.tags) && r.tags.includes(args.tag));
    const total = rows.length;
    rows = rows.slice((page - 1) * pageSize, page * pageSize);
    return { media: rows.map(mediaToDto), total, page, pageSize };
  }
  const total = await db.mediaAsset.count({ where });
  return { media: rows.map(mediaToDto), total, page, pageSize };
}

export async function getMediaFile(db: Db, organizationId: string, id: string, storage?: StorageConfig) {
  const asset = await db.mediaAsset.findFirst({
    where: { id, organizationId, deletedAt: null },
  });
  if (!asset) return null;
  const body = await getObject(storage ?? storageConfigFromEnv(), asset.storageKey);
  return { body, mimeType: asset.mimeType, fileName: asset.fileName };
}

export async function renameMedia(db: Db, args: {
  organizationId: string; userId: string; id: string; input: unknown;
}) {
  const asset = await db.mediaAsset.findFirst({
    where: { id: args.id, organizationId: args.organizationId, deletedAt: null },
  });
  if (!asset) return null;
  const raw = (args.input ?? {}) as Record<string, unknown>;
  const data: Db = {};
  if (raw.fileName !== undefined) {
    const name = sanitizeFileName(String(raw.fileName ?? ""));
    if (!name || name === "tep") throw new ValidationError("Tên tệp không hợp lệ");
    data.fileName = name;
  }
  if (raw.folder !== undefined) data.folder = cleanOptional(raw.folder, 200);
  if (raw.tags !== undefined) data.tags = cleanTags(raw.tags);
  if (raw.brandTag !== undefined) data.brandTag = cleanOptional(raw.brandTag, 200);
  if (raw.productTag !== undefined) data.productTag = cleanOptional(raw.productTag, 200);
  if (Object.keys(data).length === 0) throw new ValidationError("Không có thông tin nào để cập nhật");
  const updated = await db.mediaAsset.update({ where: { id: args.id }, data });
  await db.auditLog.create({ data: {
    organizationId: args.organizationId, userId: args.userId,
    action: "media.update", status: "SUCCESS", details: { mediaId: args.id },
  } });
  return mediaToDto(updated);
}

export async function deleteMedia(db: Db, args: {
  organizationId: string; userId: string; id: string; storage?: StorageConfig;
}) {
  const asset = await db.mediaAsset.findFirst({
    where: { id: args.id, organizationId: args.organizationId, deletedAt: null },
  });
  if (!asset) return null;
  // Soft-delete metadata first; object removal is best-effort afterwards so a
  // storage hiccup never leaves a visible-but-broken asset.
  await db.mediaAsset.update({ where: { id: args.id }, data: { deletedAt: new Date() } });
  await deleteObject(args.storage ?? storageConfigFromEnv(), asset.storageKey).catch(() => undefined);
  await db.auditLog.create({ data: {
    organizationId: args.organizationId, userId: args.userId,
    action: "media.delete", status: "SUCCESS", details: { mediaId: args.id },
  } });
  return { id: args.id, deleted: true };
}
