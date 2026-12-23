export declare const OAUTH_STATE_TTL_MS: number;
export declare function generateOAuthState(): string;
export declare function hashOAuthState(state: string): string;
export interface OAuthStateRecord {
    stateHash: string;
    userId: string;
    organizationId: string;
    expiresAt: Date;
    consumedAt: Date | null;
}
export type OAuthStateValidation = {
    ok: true;
} | {
    ok: false;
    reasonVi: string;
};
export declare function validateOAuthStateRecord(record: OAuthStateRecord | null | undefined, presentedState: string | null | undefined, now?: Date): OAuthStateValidation;
