export interface ClaimWarning {
    type: string;
    labelVi: string;
    excerpt: string;
    messageVi: string;
}
/**
 * Check text for risky claims. `forbiddenExpressions` (from the brand profile,
 * user-supplied, separated by lines/commas/semicolons) are flagged too.
 */
export declare function checkClaims(text: string, forbiddenExpressions?: string | null): ClaimWarning[];
