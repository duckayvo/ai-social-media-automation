export declare const FACEBOOK_SCOPES: readonly ["pages_show_list", "pages_read_engagement", "pages_manage_posts"];
/** Phase 6: read_insights is OPTIONAL and off by default so existing OAuth
 *  connections keep working unchanged. Set META_INCLUDE_READ_INSIGHTS=true
 *  (and reconnect Pages) to grant impressions/reach insights; the permission
 *  also needs App Review for people outside the app. */
export declare function getFacebookScopes(env?: NodeJS.ProcessEnv): string[];
/** Exact callback path to register as a Valid OAuth Redirect URI in the Meta App. */
export declare const OAUTH_CALLBACK_PATH = "/api/facebook/oauth/callback";
export declare const META_NOT_CONFIGURED_MESSAGE = "Ch\u01B0a c\u1EA5u h\u00ECnh Meta App. H\u00E3y t\u1EA1o Meta App c\u00E1 nh\u00E2n, r\u1ED3i nh\u1EADp App ID v\u00E0 App Secret trong m\u1EE5c C\u00E0i \u0111\u1EB7t h\u1EC7 th\u1ED1ng (b\u1EA3n Windows) ho\u1EB7c file .env tr\u00EAn m\u00E1y ch\u1EE7 (kh\u00F4ng g\u1EEDi qua chat).";
export interface MetaConfig {
    appId: string;
    appSecret: string;
    graphApiVersion: string;
    redirectUri: string;
    frontendUrl: string;
}
export declare function getMetaConfig(env?: NodeJS.ProcessEnv): MetaConfig | null;
export declare function metaConfigured(env?: NodeJS.ProcessEnv): boolean;
