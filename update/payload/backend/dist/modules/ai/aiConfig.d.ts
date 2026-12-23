export declare const AI_NOT_CONFIGURED_MESSAGE: string;
export interface AiConfig {
    apiKey: string;
    baseUrl: string;
    model: string;
    timeoutMs: number;
}
export declare const AI_DEFAULT_BASE_URL = "https://api.openai.com/v1";
export declare const AI_DEFAULT_MODEL = "gpt-4o-mini";
export declare function getAiConfig(env?: NodeJS.ProcessEnv): AiConfig | null;
export declare function aiConfigured(env?: NodeJS.ProcessEnv): boolean;
/** Safe status for the UI — never includes the key or base URL credentials. */
export declare function aiStatus(env?: NodeJS.ProcessEnv): {
    configured: boolean;
    model: string | null;
    message: string;
};
/** Chống SSRF qua AI_BASE_URL: chỉ https công khai; http chỉ cho localhost khi phát triển. */
export declare function validateAiBaseUrl(raw: string): string | null;
