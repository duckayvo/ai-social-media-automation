import { type MetaConfig } from "./metaConfig.js";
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
export declare function parseTokenResponse(body: unknown): TokenResult;
export declare function parsePagesResponse(body: unknown): DiscoveredPage[];
export declare function parseGrantedPermissions(body: unknown): string[];
export declare function parseDebugTokenResponse(body: unknown): DebugTokenResult;
export declare class MetaClient {
    private readonly config;
    private readonly fetchFn;
    constructor(config: MetaConfig, fetchFn?: FetchFn);
    private graphUrl;
    private request;
    /** Facebook Login dialog URL with the minimum Page scopes. */
    buildOAuthUrl(state: string): string;
    exchangeCodeForToken(code: string): Promise<TokenResult>;
    exchangeLongLivedToken(shortLivedToken: string): Promise<TokenResult>;
    getMe(userToken: string): Promise<FacebookUserInfo>;
    getGrantedPermissions(userToken: string): Promise<string[]>;
    /** All Pages the user can manage, following pagination. */
    getPages(userToken: string): Promise<DiscoveredPage[]>;
    debugToken(inputToken: string): Promise<DebugTokenResult>;
    getPageInfo(pageId: string, pageToken: string): Promise<{
        name: string | null;
        pictureUrl: string | null;
        category: string | null;
    }>;
}
