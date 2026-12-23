import type { AiConfig } from "./aiConfig.js";
export declare class AiProviderError extends Error {
    status: number;
    constructor(messageVi: string, status?: number);
}
export interface AiVariant {
    caption: string;
    hashtags: string[];
    cta: string | null;
}
type FetchFn = typeof fetch;
/** Parse model output into variants. Throws (honest error) instead of faking. */
export declare function parseVariants(rawText: string, maxVariants: number): AiVariant[];
export declare function callAiProvider(config: AiConfig, prompt: {
    system: string;
    user: string;
}, fetchFn?: FetchFn): Promise<string>;
export {};
