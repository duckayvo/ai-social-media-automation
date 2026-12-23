import { type InsightsClient } from "./metaInsights.js";
type Db = any;
export declare function getOverview(db: Db, organizationId: string, query: {
    from?: string;
    to?: string;
}): Promise<{
    scheduledPending: number;
    failedJobs: number;
    engagement: {
        postsWithData: number;
        postsPublished: number;
        status: string;
        messageVi: string;
        reactions: number | null;
        comments: number | null;
        shares: number | null;
        impressions: number | null;
        reach: number | null;
        engagedUsers: number | null;
    };
    noteVi: string;
    total: number;
    published: number;
    failed: number;
    needsReauth: number;
    pending: number;
    planned: number;
    draft: number;
    cancelled: number;
    successRate: number | null;
    failureRate: number | null;
    range: {
        from: string;
        to: string;
    };
}>;
export declare function getPageComparison(db: Db, organizationId: string, query: {
    from?: string;
    to?: string;
}): Promise<{
    reactions: number | null;
    comments: number | null;
    shares: number | null;
    impressions: number | null;
    reach: number | null;
    postsWithData: number;
    insightsStatus: string;
    insightsMessageVi: string | null;
    total: number;
    published: number;
    failed: number;
    needsReauth: number;
    pending: number;
    planned: number;
    draft: number;
    cancelled: number;
    successRate: number | null;
    failureRate: number | null;
    pageId: any;
    metaPageId: any;
    name: any;
    pictureUrl: any;
    connectionStatus: any;
}[]>;
export declare function getCategoryComparison(db: Db, organizationId: string, query: {
    from?: string;
    to?: string;
}): Promise<({
    key: string;
    label: string;
} & import("./analyticsLogic.js").Summary)[]>;
export declare function getCampaignComparison(db: Db, organizationId: string, query: {
    from?: string;
    to?: string;
}): Promise<({
    key: string;
    label: string;
} & import("./analyticsLogic.js").Summary)[]>;
export declare function getTimeseries(db: Db, organizationId: string, query: {
    from?: string;
    to?: string;
    granularity?: string;
}): Promise<{
    granularity: import("./analyticsLogic.js").Granularity;
    timezone: string;
    range: {
        from: string;
        to: string;
    };
    buckets: import("./analyticsLogic.js").TimeBucket[];
}>;
export declare function getTopPosts(db: Db, organizationId: string, query: {
    from?: string;
    to?: string;
    limit?: number;
}): Promise<{
    targetId: any;
    facebookPostId: any;
    facebookPostUrl: string;
    title: any;
    bodyPreview: string;
    pageName: any;
    categoryLabel: string | null;
    publishedAt: string | null;
    reactions: any;
    comments: any;
    shares: any;
    impressions: any;
    reach: any;
    engagedUsers: any;
    engagement: number | null;
    metricsStatus: string;
    metricsMessageVi: string | null;
    fetchedAt: string | null;
}[]>;
export declare function exportAnalyticsCsv(db: Db, organizationId: string, query: {
    from?: string;
    to?: string;
}): Promise<string>;
export interface SyncDeps {
    client: () => InsightsClient | null;
    encryptionKey: () => Buffer;
    now: () => Date;
}
export declare const defaultSyncDeps: SyncDeps;
export declare function syncInsights(db: Db, args: {
    organizationId: string;
    userId: string | null;
}, deps?: SyncDeps): Promise<{
    status: string;
    syncedPosts: number;
    syncedPages: number;
    unavailable: {
        pageName: string;
        facebookPostId: string | null;
        reasonVi: string;
    }[];
    messageVi: string;
}>;
/** Worker entry: sync every organization (repeatable BullMQ job). */
export declare function syncAllOrganizations(db: Db, deps?: SyncDeps): Promise<{
    status: string;
    organizations: number;
    syncedPosts?: undefined;
} | {
    status: string;
    organizations: number;
    syncedPosts: number;
}>;
export {};
