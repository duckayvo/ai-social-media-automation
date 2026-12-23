import { type BrandProfileFacts } from "./promptBuilder.js";
import type { AiConfig } from "./aiConfig.js";
type Db = any;
export declare function brandProfileToDto(profile: Db): Db;
export declare function listBrandProfiles(db: Db, organizationId: string): Promise<any>;
export declare function getBrandProfile(db: Db, organizationId: string, id: string): Promise<any>;
export declare function createBrandProfile(db: Db, args: {
    organizationId: string;
    userId: string;
    input: unknown;
}): Promise<any>;
export declare function updateBrandProfile(db: Db, args: {
    organizationId: string;
    userId: string;
    id: string;
    input: unknown;
}): Promise<any>;
export declare function deleteBrandProfile(db: Db, args: {
    organizationId: string;
    userId: string;
    id: string;
}): Promise<{
    deleted: boolean;
    id: string;
} | null>;
/** Resolve page + profile for generation/calendar, org-scoped. */
export declare function resolveProfileAndPage(db: Db, organizationId: string, facebookPageId: string | null, brandProfileId: string | null): Promise<{
    profile: Db | null;
    page: Db | null;
}>;
declare function profileFacts(profile: Db | null): BrandProfileFacts | null;
export interface GenerateDeps {
    fetchFn?: typeof fetch;
}
export declare function generateContent(db: Db, config: AiConfig, args: {
    organizationId: string;
    userId: string;
    input: unknown;
}, deps?: GenerateDeps): Promise<{
    variants: {
        claimWarnings: import("./claimChecker.js").ClaimWarning[];
        caption: string;
        hashtags: string[];
        cta: string | null;
    }[];
    category: string;
    categoryLabel: string | null;
    brandProfileId: any;
    facebookPageId: string | null;
    model: string;
    historyId: any;
    noteVi: string;
}>;
export declare function listGenerationHistory(db: Db, organizationId: string, limit?: number): Promise<any>;
export { profileFacts };
