// Phase 4 — OpenAI-compatible chat-completions provider + variant parsing.
// Errors are mapped to honest Vietnamese messages; the API key is never
// included in errors, logs or responses. Tests inject a mock fetch (labelled
// as mock in the test file) — production code always calls the real provider.
import type { AiConfig } from "./aiConfig.js";
import { normalizeHashtags, ValidationError } from "./aiValidation.js";

export class AiProviderError extends Error {
  status: number;
  constructor(messageVi: string, status = 502) {
    super(messageVi);
    this.status = status;
  }
}

export interface AiVariant {
  caption: string;
  hashtags: string[];
  cta: string | null;
}

type FetchFn = typeof fetch;

/** Parse model output into variants. Throws (honest error) instead of faking. */
export function parseVariants(rawText: string, maxVariants: number): AiVariant[] {
  if (!rawText || !rawText.trim()) {
    throw new AiProviderError("AI trả về nội dung trống. Vui lòng thử lại.");
  }
  let text = rawText.trim();
  const fence = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) text = fence[1].trim();
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) {
    throw new AiProviderError("AI trả về định dạng không đọc được. Vui lòng thử lại.");
  }
  let parsed: unknown;
  try { parsed = JSON.parse(text.slice(start, end + 1)); }
  catch { throw new AiProviderError("AI trả về định dạng không đọc được. Vui lòng thử lại."); }
  const list = (parsed as { variants?: unknown }).variants;
  if (!Array.isArray(list) || list.length === 0) {
    throw new AiProviderError("AI không trả về biến thể nội dung nào. Vui lòng thử lại.");
  }
  const variants: AiVariant[] = [];
  for (const item of list.slice(0, maxVariants)) {
    if (!item || typeof item !== "object") continue;
    const v = item as Record<string, unknown>;
    const caption = typeof v.caption === "string" ? v.caption.trim() : "";
    if (!caption) continue;
    if (caption.length > 10000) {
      throw new AiProviderError("AI trả về caption quá dài bất thường. Vui lòng thử lại.");
    }
    let hashtags: string[] = [];
    try { hashtags = normalizeHashtags(v.hashtags ?? [], "Hashtag"); }
    catch (err) {
      if (!(err instanceof ValidationError)) throw err;
      hashtags = [];
    }
    const cta = typeof v.cta === "string" && v.cta.trim() ? v.cta.trim().slice(0, 200) : null;
    variants.push({ caption, hashtags, cta });
  }
  if (variants.length === 0) {
    throw new AiProviderError("AI không trả về biến thể nội dung hợp lệ nào. Vui lòng thử lại.");
  }
  return variants;
}

export async function callAiProvider(
  config: AiConfig,
  prompt: { system: string; user: string },
  fetchFn: FetchFn = fetch,
): Promise<string> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), config.timeoutMs);
  let res: Response;
  try {
    res = await fetchFn(config.baseUrl + "/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer " + config.apiKey,
      },
      body: JSON.stringify({
        model: config.model,
        temperature: 0.7,
        messages: [
          { role: "system", content: prompt.system },
          { role: "user", content: prompt.user },
        ],
      }),
      signal: controller.signal,
    });
  } catch (err) {
    if (err instanceof Error && err.name === "AbortError") {
      throw new AiProviderError("AI phản hồi quá lâu (hết thời gian chờ). Vui lòng thử lại.", 504);
    }
    throw new AiProviderError("Không kết nối được tới nhà cung cấp AI. Kiểm tra mạng/AI_BASE_URL rồi thử lại.", 502);
  } finally {
    clearTimeout(timer);
  }
  if (!res.ok) {
    // Never echo provider body (may contain account details); status only.
    if (res.status === 401 || res.status === 403) {
      throw new AiProviderError("Khoá AI (AI_API_KEY) không hợp lệ hoặc không có quyền dùng model này. Kiểm tra lại .env trên máy chủ.", 502);
    }
    if (res.status === 429) {
      throw new AiProviderError("Nhà cung cấp AI đang giới hạn tần suất (rate limit) hoặc hết hạn mức. Vui lòng thử lại sau.", 429);
    }
    if (res.status === 404) {
      throw new AiProviderError("Không tìm thấy model AI đã cấu hình (AI_MODEL/AI_BASE_URL). Kiểm tra lại .env trên máy chủ.", 502);
    }
    throw new AiProviderError("Nhà cung cấp AI trả lỗi (mã " + res.status + "). Vui lòng thử lại sau.", 502);
  }
  let data: unknown;
  try { data = await res.json(); }
  catch { throw new AiProviderError("AI trả về dữ liệu không đọc được. Vui lòng thử lại."); }
  const content = (data as { choices?: Array<{ message?: { content?: unknown } }> })
    ?.choices?.[0]?.message?.content;
  if (typeof content !== "string" || !content.trim()) {
    throw new AiProviderError("AI trả về nội dung trống. Vui lòng thử lại.");
  }
  return content;
}
