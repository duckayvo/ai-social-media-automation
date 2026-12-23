import type { DiscoveredPage, FacebookUserInfo, MetaClient } from "./metaClient.js";
type Db = any;
export interface PageDto {
    id: string;
    pageId: string;
    name: string;
    pictureUrl: string | null;
    category: string | null;
    status: string;
    statusLabel: string;
    publishCapable: boolean;
    tasks: string[];
    permissions: string[];
    hasToken: boolean;
    tokenExpiresAt: string | null;
    lastCheckedAt: string | null;
    facebookAccountName: string | null;
}
export declare function pageToDto(row: any): PageDto;
export declare function createOAuthState(db: Db, input: {
    userId: string;
    organizationId: string;
}): Promise<string>;
export declare function consumeOAuthState(db: Db, presentedState: string | null | undefined): Promise<{
    userId: string;
    organizationId: string;
}>;
export declare function saveFacebookConnection(db: Db, input: {
    organizationId: string;
    userId: string;
    fbUser: FacebookUserInfo;
    userToken: string;
    userTokenExpiresAt: Date | null;
    grantedPermissions: string[];
    pages: DiscoveredPage[];
    encryptionKey: Buffer;
}): Promise<{
    pageCount: number;
    publishCapableCount: number;
}>;
export declare function listPages(db: Db, organizationId: string): Promise<PageDto[]>;
export declare function getConnectionSummary(db: Db, organizationId: string): Promise<{
    totalPages: any;
    publishCapablePages: any;
    byStatus: Record<string, number>;
    accounts: any;
}>;
export declare function disconnectPage(db: Db, input: {
    organizationId: string;
    userId: string;
    pageRowId: string;
}): Promise<PageDto | null>;
/** Re-checks a Page against Meta: refreshes info/tasks/token via the stored
 *  user token when available, otherwise validates the Page token via
 *  debug_token. Updates the stored status honestly on Meta errors. */
export declare function refreshPage(db: Db, client: MetaClient, input: {
    organizationId: string;
    userId: string;
    pageRowId: string;
    encryptionKey: Buffer;
}): Promise<{
    page: PageDto;
    warningVi: string | null;
} | null>;
export {};
