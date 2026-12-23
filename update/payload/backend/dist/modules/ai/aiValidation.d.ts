import { ValidationError } from "../posts/postValidation.js";
export { ValidationError };
export declare const TONES: readonly [{
    readonly key: "than_thien";
    readonly labelVi: "Thân thiện, gần gũi";
}, {
    readonly key: "chuyen_nghiep";
    readonly labelVi: "Chuyên nghiệp, tin cậy";
}, {
    readonly key: "ban_hang";
    readonly labelVi: "Bán hàng, thúc đẩy hành động";
}, {
    readonly key: "giao_duc";
    readonly labelVi: "Giáo dục, chia sẻ kiến thức";
}, {
    readonly key: "hai_huoc";
    readonly labelVi: "Hài hước nhẹ nhàng";
}, {
    readonly key: "sang_trong";
    readonly labelVi: "Sang trọng, tinh tế";
}];
export declare function toneLabelVi(key: string | null | undefined): string | null;
export declare function normalizeHashtags(value: unknown, fieldVi?: string): string[];
export interface NormalizedBrandProfile {
    facebookPageId: string | null;
    brandName: string;
    industry: string | null;
    targetCustomers: string | null;
    positioning: string | null;
    toneOfVoice: string | null;
    productInfo: string | null;
    forbiddenExpressions: string | null;
    preferredExpressions: string | null;
    contactInfo: string | null;
    website: string | null;
    defaultHashtags: string[];
    defaultCta: string | null;
    language: string;
    isOrgDefault: boolean;
}
export declare function validateBrandProfileInput(raw: unknown): NormalizedBrandProfile;
export interface NormalizedGenerateInput {
    facebookPageId: string | null;
    brandProfileId: string | null;
    category: string;
    topic: string;
    productInfo: string | null;
    tone: string | null;
    variantCount: number;
    ctaPreference: string | null;
    hashtagPreference: string[];
    extraInstructions: string | null;
}
export declare const MAX_VARIANTS = 5;
export declare function validateGenerateInput(raw: unknown): NormalizedGenerateInput;
export interface NormalizedCalendarInput {
    period: "week" | "month";
    startDate: string | null;
    facebookPageId: string | null;
    brandProfileId: string | null;
    postsPerWeek: number;
}
export declare function validateCalendarInput(raw: unknown): NormalizedCalendarInput;
