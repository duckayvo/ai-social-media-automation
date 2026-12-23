import { getFacebookScopes, type MetaConfig } from "./metaConfig.js";
import { MetaApiError, metaErrorFromBody } from "./metaErrors.js";

// Official Meta Graph API client (server-side only). Tokens travel in the
// Authorization header where Meta supports it; token-exchange calls carry the
// App Secret in query params per Meta's documented flow. URLs are NEVER logged
// or embedded in error messages because they can contain secrets/tokens.
export type FetchFn = (url: string, init?: RequestInit) => Promise<Response>;

export interface TokenResult {
  accessToken: string;
  expiresInSeconds: number | null;
}
export interface FacebookUserInfo {
  id: string;
  name: string | null;
}
export interface DiscoveredPage {
  pageId: string;
  name: string;
  pictureUrl: string | null;
  category: string | null;
  tasks: string[];
  accessToken: string;
}
export interface DebugTokenResult {
  isValid: boolean;
  appId: string | null;
  userId: string | null;
  scopes: string[];
  expiresAt: Date | null;
}

export function parseTokenResponse(body: unknown): TokenResult {
  const data = body as { access_token?: string; expires_in?: number };
  if (!data?.access_token) {
    throw new MetaApiError({ rawMessage: "Meta không trả về access token" });
  }
  return {
    accessToken: data.access_token,
    expiresInSeconds: typeof data.expires_in === "number" ? data.expires_in : null,
  };
}

export function parsePagesResponse(body: unknown): DiscoveredPage[] {
  const data = (body as { data?: unknown[] })?.data ?? [];
  const pages: DiscoveredPage[] = [];
  for (const raw of data) {
    const p = raw as {
      id?: string; name?: string; category?: string; access_token?: string;
      tasks?: string[]; picture?: { data?: { url?: string } };
    };
    if (!p.id || !p.access_token) continue; // a Page without a token cannot be connected
    pages.push({
      pageId: p.id,
      name: p.name ?? p.id,
      pictureUrl: p.picture?.data?.url ?? null,
      category: p.category ?? null,
      tasks: Array.isArray(p.tasks) ? p.tasks.filter((t): t is string => typeof t === "string") : [],
      accessToken: p.access_token,
    });
  }
  return pages;
}

export function parseGrantedPermissions(body: unknown): string[] {
  const data = (body as { data?: { permission?: string; status?: string }[] })?.data ?? [];
  return data.filter((p) => p.status === "granted" && p.permission).map((p) => p.permission as string);
}

export function parseDebugTokenResponse(body: unknown): DebugTokenResult {
  const d = (body as { data?: Record<string, unknown> })?.data ?? {};
  const expiresAtSec = typeof d.expires_at === "number" ? d.expires_at : 0;
  return {
    isValid: d.is_valid === true,
    appId: typeof d.app_id === "string" ? d.app_id : null,
    userId: typeof d.user_id === "string" ? d.user_id : null,
    scopes: Array.isArray(d.scopes) ? (d.scopes as string[]) : [],
    expiresAt: expiresAtSec > 0 ? new Date(expiresAtSec * 1000) : null, // 0 = never expires
  };
}

export class MetaClient {
  constructor(
    private readonly config: MetaConfig,
    private readonly fetchFn: FetchFn = fetch,
  ) {}

  private graphUrl(path: string, params: Record<string, string> = {}): string {
    const url = new URL("https://graph.facebook.com/" + this.config.graphApiVersion + path);
    for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
    return url.toString();
  }

  private async request(url: string, bearerToken?: string): Promise<unknown> {
    let res: Response;
    try {
      res = await this.fetchFn(url, {
        headers: bearerToken ? { Authorization: "Bearer " + bearerToken } : {},
      });
    } catch {
      throw new MetaApiError({ rawMessage: "Không kết nối được tới máy chủ Meta (lỗi mạng)" });
    }
    const body: unknown = await res.json().catch(() => null);
    const err = metaErrorFromBody(body, res.status);
    if (err) throw err;
    if (!res.ok) throw new MetaApiError({ httpStatus: res.status, rawMessage: "Meta trả về HTTP " + res.status });
    return body;
  }

  /** Facebook Login dialog URL with the minimum Page scopes. */
  buildOAuthUrl(state: string): string {
    const url = new URL("https://www.facebook.com/" + this.config.graphApiVersion + "/dialog/oauth");
    url.searchParams.set("client_id", this.config.appId);
    url.searchParams.set("redirect_uri", this.config.redirectUri);
    url.searchParams.set("state", state);
    url.searchParams.set("scope", getFacebookScopes().join(","));
    url.searchParams.set("response_type", "code");
    return url.toString();
  }

  async exchangeCodeForToken(code: string): Promise<TokenResult> {
    const body = await this.request(this.graphUrl("/oauth/access_token", {
      client_id: this.config.appId,
      redirect_uri: this.config.redirectUri,
      client_secret: this.config.appSecret,
      code,
    }));
    return parseTokenResponse(body);
  }

  async exchangeLongLivedToken(shortLivedToken: string): Promise<TokenResult> {
    const body = await this.request(this.graphUrl("/oauth/access_token", {
      grant_type: "fb_exchange_token",
      client_id: this.config.appId,
      client_secret: this.config.appSecret,
      fb_exchange_token: shortLivedToken,
    }));
    return parseTokenResponse(body);
  }

  async getMe(userToken: string): Promise<FacebookUserInfo> {
    const body = (await this.request(this.graphUrl("/me", { fields: "id,name" }), userToken)) as {
      id?: string; name?: string;
    };
    if (!body.id) throw new MetaApiError({ rawMessage: "Meta không trả về thông tin tài khoản" });
    return { id: body.id, name: body.name ?? null };
  }

  async getGrantedPermissions(userToken: string): Promise<string[]> {
    return parseGrantedPermissions(await this.request(this.graphUrl("/me/permissions"), userToken));
  }

  /** All Pages the user can manage, following pagination. */
  async getPages(userToken: string): Promise<DiscoveredPage[]> {
    const pages: DiscoveredPage[] = [];
    let url: string | null = this.graphUrl("/me/accounts", {
      fields: "id,name,picture,access_token,tasks,category",
      limit: "100",
    });
    while (url) {
      const body = (await this.request(url, userToken)) as { paging?: { next?: string } };
      pages.push(...parsePagesResponse(body));
      const next = body.paging?.next;
      // Only follow pagination back to Meta's own Graph host.
      url = next && new URL(next).hostname === "graph.facebook.com" ? next : null;
    }
    return pages;
  }

  async debugToken(inputToken: string): Promise<DebugTokenResult> {
    const body = await this.request(this.graphUrl("/debug_token", {
      input_token: inputToken,
      access_token: this.config.appId + "|" + this.config.appSecret,
    }));
    return parseDebugTokenResponse(body);
  }

  async getPageInfo(pageId: string, pageToken: string): Promise<{ name: string | null; pictureUrl: string | null; category: string | null }> {
    const body = (await this.request(
      this.graphUrl("/" + encodeURIComponent(pageId), { fields: "id,name,picture,category" }),
      pageToken,
    )) as { name?: string; category?: string; picture?: { data?: { url?: string } } };
    return { name: body.name ?? null, pictureUrl: body.picture?.data?.url ?? null, category: body.category ?? null };
  }
}
