// Meta App configuration — read from environment on every call (testable, and a
// config change only needs a backend restart). Secrets live ONLY in .env on the
// server: never in frontend code, never in chat, never in logs/API responses.
export const FACEBOOK_SCOPES = [
  "pages_show_list",
  "pages_read_engagement",
  "pages_manage_posts",
] as const;

/** Phase 6: read_insights is OPTIONAL and off by default so existing OAuth
 *  connections keep working unchanged. Set META_INCLUDE_READ_INSIGHTS=true
 *  (and reconnect Pages) to grant impressions/reach insights; the permission
 *  also needs App Review for people outside the app. */
export function getFacebookScopes(env: NodeJS.ProcessEnv = process.env): string[] {
  const scopes: string[] = [...FACEBOOK_SCOPES];
  if ((env.META_INCLUDE_READ_INSIGHTS ?? "").trim().toLowerCase() === "true") {
    scopes.push("read_insights");
  }
  return scopes;
}

/** Exact callback path to register as a Valid OAuth Redirect URI in the Meta App. */
export const OAUTH_CALLBACK_PATH = "/api/facebook/oauth/callback";

export const META_NOT_CONFIGURED_MESSAGE =
  "Chưa cấu hình Meta App. Hãy tạo Meta App cá nhân, rồi nhập App ID và App Secret trong mục Cài đặt hệ thống (bản Windows) hoặc file .env trên máy chủ (không gửi qua chat).";

export interface MetaConfig {
  appId: string;
  appSecret: string;
  graphApiVersion: string;
  redirectUri: string;
  frontendUrl: string;
}

export function getMetaConfig(env: NodeJS.ProcessEnv = process.env): MetaConfig | null {
  const appId = (env.META_APP_ID ?? "").trim();
  const appSecret = (env.META_APP_SECRET ?? "").trim();
  if (!appId || !appSecret || /CHANGE_ME/i.test(appSecret)) return null;
  const redirectUri =
    (env.META_REDIRECT_URI ?? env.META_OAUTH_REDIRECT_URI ?? "").trim() ||
    "http://localhost:4000" + OAUTH_CALLBACK_PATH;
  const frontendUrl =
    (env.FRONTEND_URL ?? "").trim() ||
    (env.CORS_ORIGIN ?? "").split(",")[0]?.trim() ||
    "http://localhost:5173";
  const graphApiVersion = (env.META_GRAPH_API_VERSION ?? "v21.0").trim() || "v21.0";
  if (!/^v\d+\.\d+$/.test(graphApiVersion)) return null;
  try {
    const r = new URL(redirectUri); const f = new URL(frontendUrl);
    if (!["http:", "https:"].includes(r.protocol) || !["http:", "https:"].includes(f.protocol)) return null;
    if (r.username || r.password || f.username || f.password) return null;
    if (env.APP_MODE === "production" && (r.protocol !== "https:" || f.protocol !== "https:")) return null;
  } catch { return null; }
  return {
    appId,
    appSecret,
    graphApiVersion,
    redirectUri,
    frontendUrl: frontendUrl.replace(/\/+$/, ""),
  };
}

export function metaConfigured(env: NodeJS.ProcessEnv = process.env): boolean {
  return getMetaConfig(env) !== null;
}
