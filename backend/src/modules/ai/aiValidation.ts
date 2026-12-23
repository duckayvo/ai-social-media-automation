// Phase 4 — input validation for brand profiles, AI generation and calendar
// suggestions (pure, unit-tested). Reuses the 12 content categories of Phase 3.
import { CONTENT_CATEGORIES, ValidationError } from "../posts/postValidation.js";

export { ValidationError };

const CATEGORY_KEYS = new Set<string>(CONTENT_CATEGORIES.map((c) => c.key));

export const TONES = [
  { key: "than_thien", labelVi: "Thân thiện, gần gũi" },
  { key: "chuyen_nghiep", labelVi: "Chuyên nghiệp, tin cậy" },
  { key: "ban_hang", labelVi: "Bán hàng, thúc đẩy hành động" },
  { key: "giao_duc", labelVi: "Giáo dục, chia sẻ kiến thức" },
  { key: "hai_huoc", labelVi: "Hài hước nhẹ nhàng" },
  { key: "sang_trong", labelVi: "Sang trọng, tinh tế" },
] as const;
const TONE_KEYS = new Set<string>(TONES.map((t) => t.key));
export function toneLabelVi(key: string | null | undefined): string | null {
  return TONES.find((t) => t.key === key)?.labelVi ?? null;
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
  return url;
}
export function normalizeHashtags(value: unknown, fieldVi = "Hashtag"): string[] {
  if (value === undefined || value === null) return [];
  const raw = Array.isArray(value) ? value : typeof value === "string" ? value.split(/[\s,;]+/) : null;
  if (!raw || raw.some((v) => typeof v !== "string")) throw new ValidationError(fieldVi + " không hợp lệ");
  const tags: string[] = [];
  for (const item of raw as string[]) {
    const tag = item.trim().replace(/^#+/, "").replace(/\s+/g, "");
    if (!tag) continue;
    if (tag.length > 60) throw new ValidationError(fieldVi + " quá dài (tối đa 60 ký tự mỗi hashtag)");
    const withHash = "#" + tag;
    if (!tags.includes(withHash)) tags.push(withHash);
  }
  if (tags.length > 20) throw new ValidationError(fieldVi + " tối đa 20 hashtag");
  return tags;
}

// ---------- Brand profile ----------
export interface NormalizedBrandProfile {
  facebookPageId: string | null;
  brandName: string;
  industry: string | null;
  targetCustomers: string | null;
  positioning: string | null;
  toneOfVoice: string | null;
  productInfo: string | null;
  forbiddenExpressions: string | null;
  preferredExpressions: string | null;
  contactInfo: string | null;
  website: string | null;
  defaultHashtags: string[];
  defaultCta: string | null;
  language: string;
  isOrgDefault: boolean;
}

export function validateBrandProfileInput(raw: unknown): NormalizedBrandProfile {
  if (!raw || typeof raw !== "object") throw new ValidationError("Dữ liệu hồ sơ thương hiệu không hợp lệ");
  const input = raw as Record<string, unknown>;
  const brandName = clean(input.brandName, 200, "Tên thương hiệu");
  if (!brandName) throw new ValidationError("Thiếu tên thương hiệu");
  const language = clean(input.language, 16, "Ngôn ngữ") ?? "vi";
  if (language !== "vi") throw new ValidationError("Phase 4 chỉ hỗ trợ ngôn ngữ tiếng Việt (vi)");
  const facebookPageId = clean(input.facebookPageId, 128, "Fanpage");
  const isOrgDefault = input.isOrgDefault === true;
  if (isOrgDefault && facebookPageId) {
    throw new ValidationError("Hồ sơ mặc định của tổ chức không gắn với một Fanpage cụ thể");
  }
  return {
    facebookPageId,
    brandName,
    industry: clean(input.industry, 200, "Ngành hàng"),
    targetCustomers: clean(input.targetCustomers, 2000, "Khách hàng mục tiêu"),
    positioning: clean(input.positioning, 2000, "Định vị thương hiệu"),
    toneOfVoice: clean(input.toneOfVoice, 1000, "Giọng điệu thương hiệu"),
    productInfo: clean(input.productInfo, 8000, "Thông tin sản phẩm/dịch vụ do bạn cung cấp"),
    forbiddenExpressions: clean(input.forbiddenExpressions, 2000, "Từ/cụm từ cấm dùng"),
    preferredExpressions: clean(input.preferredExpressions, 2000, "Từ/cụm từ nên dùng"),
    contactInfo: clean(input.contactInfo, 1000, "Thông tin liên hệ"),
    website: cleanUrl(input.website, "Website"),
    defaultHashtags: normalizeHashtags(input.defaultHashtags, "Hashtag mặc định"),
    defaultCta: clean(input.defaultCta, 200, "CTA mặc định"),
    language,
    isOrgDefault,
  };
}

// ---------- AI generation ----------
export interface NormalizedGenerateInput {
  facebookPageId: string | null;
  brandProfileId: string | null;
  category: string;
  topic: string;
  productInfo: string | null;
  tone: string | null;
  variantCount: number;
  ctaPreference: string | null;
  hashtagPreference: string[];
  extraInstructions: string | null;
}

export const MAX_VARIANTS = 5;

export function validateGenerateInput(raw: unknown): NormalizedGenerateInput {
  if (!raw || typeof raw !== "object") throw new ValidationError("Dữ liệu yêu cầu tạo nội dung không hợp lệ");
  const input = raw as Record<string, unknown>;
  const category = clean(input.category, 64, "Nhóm nội dung");
  if (!category || !CATEGORY_KEYS.has(category)) {
    throw new ValidationError("Nhóm nội dung phải thuộc 12 nhóm cho phép");
  }
  const topic = clean(input.topic, 500, "Chủ đề bài viết");
  if (!topic) throw new ValidationError("Thiếu chủ đề bài viết — AI chỉ viết từ thông tin bạn cung cấp");
  const tone = clean(input.tone, 64, "Giọng điệu");
  if (tone && !TONE_KEYS.has(tone)) throw new ValidationError("Giọng điệu không thuộc danh sách cho phép");
  let variantCount = 3;
  if (input.variantCount !== undefined && input.variantCount !== null) {
    const n = Number(input.variantCount);
    if (!Number.isInteger(n) || n < 1 || n > MAX_VARIANTS) {
      throw new ValidationError("Số biến thể phải là số nguyên từ 1 đến " + MAX_VARIANTS);
    }
    variantCount = n;
  }
  return {
    facebookPageId: clean(input.facebookPageId, 128, "Fanpage"),
    brandProfileId: clean(input.brandProfileId, 128, "Hồ sơ thương hiệu"),
    category,
    topic,
    productInfo: clean(input.productInfo, 8000, "Thông tin sản phẩm/chủ đề do bạn cung cấp"),
    tone,
    variantCount,
    ctaPreference: clean(input.ctaPreference, 200, "CTA mong muốn"),
    hashtagPreference: normalizeHashtags(input.hashtagPreference, "Hashtag mong muốn"),
    extraInstructions: clean(input.extraInstructions, 1000, "Yêu cầu bổ sung"),
  };
}

// ---------- Calendar suggestions ----------
export interface NormalizedCalendarInput {
  period: "week" | "month";
  startDate: string | null; // YYYY-MM-DD (Asia/Ho_Chi_Minh calendar date)
  facebookPageId: string | null;
  brandProfileId: string | null;
  postsPerWeek: number;
}

export function validateCalendarInput(raw: unknown): NormalizedCalendarInput {
  const input = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const period = clean(input.period, 16, "Kỳ gợi ý") ?? "week";
  if (period !== "week" && period !== "month") {
    throw new ValidationError("Kỳ gợi ý chỉ chấp nhận tuần (week) hoặc tháng (month)");
  }
  const startDate = clean(input.startDate, 16, "Ngày bắt đầu");
  if (startDate && !/^\d{4}-\d{2}-\d{2}$/.test(startDate)) {
    throw new ValidationError("Ngày bắt đầu phải theo định dạng YYYY-MM-DD");
  }
  let postsPerWeek = 3;
  if (input.postsPerWeek !== undefined && input.postsPerWeek !== null) {
    const n = Number(input.postsPerWeek);
    if (!Number.isInteger(n) || n < 1 || n > 7) {
      throw new ValidationError("Số bài mỗi tuần phải là số nguyên từ 1 đến 7");
    }
    postsPerWeek = n;
  }
  return {
    period,
    startDate,
    facebookPageId: clean(input.facebookPageId, 128, "Fanpage"),
    brandProfileId: clean(input.brandProfileId, 128, "Hồ sơ thương hiệu"),
    postsPerWeek,
  };
}
