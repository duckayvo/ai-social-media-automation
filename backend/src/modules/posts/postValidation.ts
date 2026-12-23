// Phase 3 — post validation + multi-Page customization logic (pure, unit-tested).
// Publishing/scheduling engine is Phase 5: a post here is only ever DRAFT or
// PLANNED (intended time stored). Nothing in Phase 3 may mark a post published.

export const CONTENT_CATEGORIES = [
  { key: "product_intro", labelVi: "Giới thiệu sản phẩm" },
  { key: "sales", labelVi: "Bài viết bán hàng" },
  { key: "customer_education", labelVi: "Giáo dục khách hàng" },
  { key: "knowledge", labelVi: "Chia sẻ kiến thức" },
  { key: "recruit_agent", labelVi: "Tuyển đại lý" },
  { key: "recruit_distributor", labelVi: "Tuyển nhà phân phối" },
  { key: "promotion", labelVi: "Khuyến mãi" },
  { key: "branding", labelVi: "Xây dựng thương hiệu" },
  { key: "customer_care", labelVi: "Chăm sóc khách hàng" },
  { key: "engagement", labelVi: "Nội dung tương tác" },
  { key: "customer_feedback", labelVi: "Feedback khách hàng" },
  { key: "seasonal", labelVi: "Nội dung theo mùa và sự kiện" },
] as const;
export type ContentCategory = (typeof CONTENT_CATEGORIES)[number]["key"];
const CATEGORY_KEYS = new Set<string>(CONTENT_CATEGORIES.map((c) => c.key));
export function categoryLabelVi(key: string | null | undefined): string | null {
  return CONTENT_CATEGORIES.find((c) => c.key === key)?.labelVi ?? null;
}

// Honest Phase 3 statuses. PUBLISHED etc. exist in the DB enum for Phase 5 but
// are never set by Phase 3 code; labels still cover them for display completeness.
export const POST_STATUS_LABELS: Record<string, string> = {
  DRAFT: "Bản nháp",
  PLANNED: "Đã lên kế hoạch — chưa đăng",
  PENDING_PUBLISH: "Đang chờ đăng",
  PROCESSING: "Đang xử lý",
  PUBLISHED: "Đã đăng thành công",
  FAILED: "Đăng thất bại",
  CANCELLED: "Đã hủy",
  NEEDS_REAUTH: "Cần xác thực lại",
};
export function postStatusLabel(status: string): string {
  return POST_STATUS_LABELS[status] ?? status;
}

export interface PostTargetInput {
  facebookPageId: string;
  customBody?: string | null;
  customLinkUrl?: string | null;
  customCtaText?: string | null;
  customMediaIds?: string[] | null;
  plannedScheduledAt?: string | null; // ISO string; intended time only (Phase 5 publishes)
  timezone?: string | null;
}
export interface PostInput {
  title?: string | null;
  body: string;
  linkUrl?: string | null;
  ctaText?: string | null;
  category?: string | null;
  campaignId?: string | null;
  mediaIds?: string[];
  targets?: PostTargetInput[];
}

export class ValidationError extends Error {
  status = 400;
  constructor(messageVi: string) { super(messageVi); }
}

function clean(value: unknown, max: number, fieldVi: string): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== "string") throw new ValidationError(fieldVi + " không hợp lệ");
  const trimmed = value.trim();
  if (trimmed.length > max) throw new ValidationError(fieldVi + " quá dài (tối đa " + max + " ký tự)");
  return trimmed || null;
}
function cleanUrl(value: unknown, fieldVi: string): string | null {
  const url = clean(value, 2048, fieldVi);
  if (!url) return null;
  let parsed: URL;
  try { parsed = new URL(url); } catch { throw new ValidationError(fieldVi + " không phải đường link hợp lệ"); }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new ValidationError(fieldVi + " chỉ chấp nhận link http/https");
  }
  if (parsed.username || parsed.password) {
    throw new ValidationError(fieldVi + " không được chứa tên đăng nhập/mật khẩu trong link");
  }
  return url;
}
function cleanMediaIds(value: unknown, fieldVi: string): string[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value) || value.some((v) => typeof v !== "string" || !v.trim())) {
    throw new ValidationError(fieldVi + " không hợp lệ");
  }
  const ids = [...new Set(value.map((v) => (v as string).trim()))]; // dedupe, keep order (album order)
  if (ids.length > 20) throw new ValidationError(fieldVi + " tối đa 20 tệp cho một bài viết");
  return ids;
}

export interface NormalizedPost extends Required<Omit<PostInput, "targets">> {
  targets: Array<Required<Omit<PostTargetInput, "plannedScheduledAt">> & { plannedScheduledAt: Date | null }>;
  status: "DRAFT" | "PLANNED";
}

export function validatePostInput(raw: unknown, now: Date = new Date()): NormalizedPost {
  if (!raw || typeof raw !== "object") throw new ValidationError("Dữ liệu bài viết không hợp lệ");
  const input = raw as Record<string, unknown>;
  const body = clean(input.body, 20000, "Nội dung bài viết") ?? "";
  const mediaIds = cleanMediaIds(input.mediaIds, "Danh sách hình ảnh/video");
  if (!body && mediaIds.length === 0) {
    throw new ValidationError("Bài viết cần có nội dung chữ hoặc ít nhất một hình ảnh/video");
  }
  const category = clean(input.category, 64, "Nhóm nội dung");
  if (category && !CATEGORY_KEYS.has(category)) {
    throw new ValidationError("Nhóm nội dung không thuộc 12 nhóm cho phép");
  }
  const rawTargets = input.targets ?? [];
  if (!Array.isArray(rawTargets)) throw new ValidationError("Danh sách Fanpage đích không hợp lệ");
  if (rawTargets.length > 50) throw new ValidationError("Một bài viết chọn tối đa 50 Fanpage");
  const seenPages = new Set<string>();
  const targets = rawTargets.map((t) => {
    if (!t || typeof t !== "object") throw new ValidationError("Fanpage đích không hợp lệ");
    const target = t as Record<string, unknown>;
    const facebookPageId = clean(target.facebookPageId, 128, "Fanpage đích");
    if (!facebookPageId) throw new ValidationError("Thiếu Fanpage đích");
    if (seenPages.has(facebookPageId)) throw new ValidationError("Fanpage đích bị trùng trong cùng một bài viết");
    seenPages.add(facebookPageId);
    let plannedScheduledAt: Date | null = null;
    const plannedRaw = clean(target.plannedScheduledAt, 64, "Thời gian dự kiến đăng");
    if (plannedRaw) {
      plannedScheduledAt = new Date(plannedRaw);
      if (Number.isNaN(plannedScheduledAt.getTime())) {
        throw new ValidationError("Thời gian dự kiến đăng không hợp lệ");
      }
      if (plannedScheduledAt.getTime() <= now.getTime()) {
        throw new ValidationError("Thời gian dự kiến đăng phải ở tương lai");
      }
    }
    const timezone = clean(target.timezone, 64, "Múi giờ") ?? "Asia/Ho_Chi_Minh";
    try { new Intl.DateTimeFormat("vi-VN", { timeZone: timezone }); }
    catch { throw new ValidationError("Múi giờ không hợp lệ: " + timezone); }
    return {
      facebookPageId,
      customBody: clean(target.customBody, 20000, "Nội dung riêng cho Fanpage"),
      customLinkUrl: cleanUrl(target.customLinkUrl, "Link riêng cho Fanpage"),
      customCtaText: clean(target.customCtaText, 100, "Nút kêu gọi hành động riêng"),
      customMediaIds: target.customMediaIds === undefined || target.customMediaIds === null
        ? null : cleanMediaIds(target.customMediaIds, "Hình ảnh/video riêng cho Fanpage"),
      plannedScheduledAt,
      timezone,
    };
  });
  return {
    title: clean(input.title, 300, "Tên nội bộ của bài viết"),
    body,
    linkUrl: cleanUrl(input.linkUrl, "Link đính kèm"),
    ctaText: clean(input.ctaText, 100, "Nút kêu gọi hành động (CTA)"),
    category,
    campaignId: clean(input.campaignId, 128, "Chiến dịch"),
    mediaIds,
    targets,
    // Honest status: PLANNED only means an intended time is stored. Phase 5
    // is what actually publishes; never PUBLISHED/PENDING_PUBLISH here.
    status: targets.some((t) => t.plannedScheduledAt) ? "PLANNED" : "DRAFT",
  };
}

// Effective content for one Page: per-Page overrides win, otherwise the shared
// post content. Used by preview now and by the Phase 5 publisher later.
export function resolveTargetContent(
  post: { body: string; linkUrl?: string | null; ctaText?: string | null; mediaIds?: string[] | null },
  target: {
    customBody?: string | null; customLinkUrl?: string | null;
    customCtaText?: string | null; customMediaIds?: string[] | null;
  },
): { body: string; linkUrl: string | null; ctaText: string | null; mediaIds: string[]; customized: boolean } {
  const customized = Boolean(
    target.customBody || target.customLinkUrl || target.customCtaText || target.customMediaIds,
  );
  return {
    body: target.customBody ?? post.body,
    linkUrl: target.customLinkUrl ?? post.linkUrl ?? null,
    ctaText: target.customCtaText ?? post.ctaText ?? null,
    mediaIds: target.customMediaIds ?? post.mediaIds ?? [],
    customized,
  };
}
