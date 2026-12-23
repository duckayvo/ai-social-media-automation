import { type NormalizedGenerateInput } from "./aiValidation.js";
export interface BrandProfileFacts {
    brandName: string;
    industry?: string | null;
    targetCustomers?: string | null;
    positioning?: string | null;
    toneOfVoice?: string | null;
    productInfo?: string | null;
    forbiddenExpressions?: string | null;
    preferredExpressions?: string | null;
    contactInfo?: string | null;
    website?: string | null;
    defaultHashtags?: string[] | null;
    defaultCta?: string | null;
}
export declare const NO_INVENTION_RULES: string;
export declare function buildPrompt(input: NormalizedGenerateInput, profile: BrandProfileFacts | null, pageName: string | null): {
    system: string;
    user: string;
};
