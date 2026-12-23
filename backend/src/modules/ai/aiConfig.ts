// Phase 4 — AI provider configuration, read from environment only.
// The API key lives ONLY in .env on the server: never frontend, never chat,
// never logs, never API responses (status endpoint reports configured or not).
export const AI_NOT_CONFIGURED_MESSAGE =
  "Chưa cấu hình AI. Hãy nhập khoá AI trong mục Cài đặt hệ thống (bản Windows) hoặc AI_API_KEY vào file .env trên máy chủ (không gửi qua chat). " +
  "Hệ thống không tạo nội dung giả khi chưa có khoá AI thật.";

export interface AiConfig {
  apiKey: string;
  baseUrl: string; // OpenAI-compatible base, e.g. https://api.openai.com/v1
  model: string;
  timeoutMs: number;
}

export const AI_DEFAULT_BASE_URL = "https://api.openai.com/v1";
export const AI_DEFAULT_MODEL = "gpt-4o-mini";

export function getAiConfig(env: NodeJS.ProcessEnv = process.env): AiConfig | null {
  const apiKey = (env.AI_API_KEY ?? "").trim();
  if (!apiKey || apiKey.startsWith("CHANGE_ME")) return null;
  const baseUrl = validateAiBaseUrl(((env.AI_BASE_URL ?? "").trim() || AI_DEFAULT_BASE_URL).replace(/\/+$/, ""));
  if (!baseUrl) return null;
  const model = (env.AI_MODEL ?? "").trim() || AI_DEFAULT_MODEL;
  const rawTimeout = Number(env.AI_TIMEOUT_MS ?? 60000);
  const timeoutMs = Number.isFinite(rawTimeout)
    ? Math.min(180000, Math.max(5000, Math.floor(rawTimeout)))
    : 60000;
  return { apiKey, baseUrl, model, timeoutMs };
}

export function aiConfigured(env: NodeJS.ProcessEnv = process.env): boolean {
  return getAiConfig(env) !== null;
}

/** Safe status for the UI — never includes the key or base URL credentials. */
export function aiStatus(env: NodeJS.ProcessEnv = process.env) {
  const config = getAiConfig(env);
  if (!config) {
    return { configured: false, model: null as string | null, message: AI_NOT_CONFIGURED_MESSAGE };
  }
  return {
    configured: true,
    model: config.model,
    message: "Đã cấu hình AI provider (khoá lưu mã hoá phía backend, không hiển thị lại).",
  };
}

const PRIVATE_HOST = /^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.|\[?::1\]?$|.*\.local$)/i;
/** Chống SSRF qua AI_BASE_URL: chỉ https công khai; http chỉ cho localhost khi phát triển. */
export function validateAiBaseUrl(raw: string): string | null {
  let url: URL;
  try { url = new URL(raw); } catch { return null; }
  if (url.username || url.password) return null;
  const host = url.hostname.toLowerCase();
  const isLocal = host === "localhost" || host === "127.0.0.1" || host === "::1";
  if (url.protocol === "http:") return isLocal ? raw : null;
  if (url.protocol !== "https:") return null;
  if (PRIVATE_HOST.test(host) && !isLocal) return null;
  return raw;
}
