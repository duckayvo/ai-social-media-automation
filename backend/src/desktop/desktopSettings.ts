// Cài đặt bản Windows nhập trong app (Meta App ID/Secret, khoá AI):
// lưu mã hoá AES-256-GCM trong app-data/settings.json bằng khoá máy tự sinh.
// API chỉ trả trạng thái đã che — secret không bao giờ quay lại frontend.
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import path from "node:path";
import { encryptToken, decryptToken } from "../utils/encryption.js";

export interface DesktopSettings {
  metaAppId?: string;
  metaAppSecret?: string;
  metaGraphApiVersion?: string;
  includeReadInsights?: boolean;
  aiApiKey?: string;
  aiModel?: string;
  aiBaseUrl?: string;
}

const SECRET_FIELDS = ["metaAppSecret", "aiApiKey"] as const;

export function loadDesktopSettings(settingsFile: string, key: Buffer): DesktopSettings {
  try {
    const raw = JSON.parse(readFileSync(settingsFile, "utf8")) as Record<string, unknown>;
    const out: DesktopSettings = {};
    for (const field of ["metaAppId", "metaGraphApiVersion", "aiModel", "aiBaseUrl"] as const) {
      if (typeof raw[field] === "string" && (raw[field] as string).trim()) out[field] = (raw[field] as string).trim();
    }
    if (typeof raw.includeReadInsights === "boolean") out.includeReadInsights = raw.includeReadInsights;
    for (const field of SECRET_FIELDS) {
      const enc = raw[field + "Encrypted"];
      if (typeof enc === "string" && enc) {
        try { out[field] = decryptToken(enc, key); } catch { /* khoá máy đổi -> coi như chưa nhập */ }
      }
    }
    return out;
  } catch {
    return {};
  }
}

export function saveDesktopSettings(settingsFile: string, key: Buffer, settings: DesktopSettings): void {
  mkdirSync(path.dirname(settingsFile), { recursive: true });
  const raw: Record<string, unknown> = {};
  for (const field of ["metaAppId", "metaGraphApiVersion", "aiModel", "aiBaseUrl"] as const) {
    if (settings[field]?.trim()) raw[field] = settings[field]!.trim();
  }
  if (typeof settings.includeReadInsights === "boolean") raw.includeReadInsights = settings.includeReadInsights;
  for (const field of SECRET_FIELDS) {
    if (settings[field]?.trim()) raw[field + "Encrypted"] = encryptToken(settings[field]!.trim(), key);
  }
  writeFileSync(settingsFile, JSON.stringify(raw, null, 2), { mode: 0o600 });
}

/** Đưa cài đặt vào process.env để các module Meta/AI hiện tại đọc như cũ. */
export function applyDesktopSettingsToEnv(settings: DesktopSettings, env: NodeJS.ProcessEnv = process.env): void {
  const set = (name: string, value?: string) => { if (value?.trim()) env[name] = value.trim(); };
  set("META_APP_ID", settings.metaAppId);
  set("META_APP_SECRET", settings.metaAppSecret);
  set("META_GRAPH_API_VERSION", settings.metaGraphApiVersion);
  set("AI_API_KEY", settings.aiApiKey);
  set("AI_MODEL", settings.aiModel);
  set("AI_BASE_URL", settings.aiBaseUrl);
  if (typeof settings.includeReadInsights === "boolean") {
    env.META_INCLUDE_READ_INSIGHTS = settings.includeReadInsights ? "true" : "false";
  }
}

function mask(value?: string): string | null {
  if (!value) return null;
  return value.length <= 4 ? "••••" : "••••" + value.slice(-4);
}

/** DTO an toàn cho màn hình Cài đặt: không chứa secret nguyên văn. */
export function maskedDesktopSettings(settings: DesktopSettings) {
  return {
    metaAppId: settings.metaAppId ?? "",
    metaAppSecretConfigured: Boolean(settings.metaAppSecret),
    metaAppSecretMasked: mask(settings.metaAppSecret),
    metaGraphApiVersion: settings.metaGraphApiVersion ?? "v21.0",
    includeReadInsights: Boolean(settings.includeReadInsights),
    aiApiKeyConfigured: Boolean(settings.aiApiKey),
    aiApiKeyMasked: mask(settings.aiApiKey),
    aiModel: settings.aiModel ?? "",
    aiBaseUrl: settings.aiBaseUrl ?? "",
  };
}
