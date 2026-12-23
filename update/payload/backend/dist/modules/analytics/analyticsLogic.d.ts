export declare const UNAVAILABLE_VI = "Ch\u01B0a c\u00F3 d\u1EEF li\u1EC7u \u2014 thi\u1EBFu quy\u1EC1n/k\u1EBFt n\u1ED1i";
export declare const NO_SNAPSHOT_VI = "Ch\u01B0a c\u00F3 d\u1EEF li\u1EC7u \u2014 ch\u01B0a \u0111\u1ED3ng b\u1ED9 s\u1ED1 li\u1EC7u t\u1EEB Meta";
export interface TargetRow {
    status: string;
    publishedAt?: Date | string | null;
    updatedAt?: Date | string | null;
    createdAt?: Date | string | null;
    pageId: string;
    pageName: string;
    category: string | null;
    categoryLabel: string | null;
    campaignId: string | null;
    campaignName: string | null;
    facebookPostId: string | null;
}
export interface DateRange {
    from: Date;
    to: Date;
}
/** Default: last 30 days. `to` is inclusive (end of that instant). */
export declare function parseDateRange(query: {
    from?: string;
    to?: string;
}, now?: Date): DateRange;
/** The date a target counts toward in reports: publish time when published,
 *  otherwise last update (failure/schedule change), else creation. */
export declare function activityDate(row: TargetRow): Date | null;
export declare function inRange(row: TargetRow, range: DateRange): boolean;
export interface Summary {
    total: number;
    published: number;
    failed: number;
    needsReauth: number;
    pending: number;
    planned: number;
    draft: number;
    cancelled: number;
    /** published / (published + failed + needsReauth); null when no attempt yet. */
    successRate: number | null;
    failureRate: number | null;
}
export declare function summarize(rows: TargetRow[]): Summary;
export declare function groupSummaries<T extends {
    key: string;
    label: string;
}>(rows: TargetRow[], keyOf: (r: TargetRow) => T): Array<T & Summary>;
export type Granularity = "day" | "week" | "month";
export declare function parseGranularity(value: string | undefined): Granularity;
/** Bucket label in local time: day=YYYY-MM-DD, month=YYYY-MM, week=Monday YYYY-MM-DD. */
export declare function bucketKey(date: Date, granularity: Granularity, timeZone?: string): string;
export interface TimeBucket extends Summary {
    bucket: string;
}
export declare function buildTimeseries(rows: TargetRow[], granularity: Granularity, range: DateRange, timeZone?: string): TimeBucket[];
export interface Engagement {
    reactions: number | null;
    comments: number | null;
    shares: number | null;
}
export declare function parseEngagement(body: unknown): Engagement;
/** One insights metric response: {data:[{name, values:[{value}]}]}. */
export declare function parseInsightsMetric(body: unknown, metric: string): number | null;
export interface SnapshotLike {
    facebookPostId: string | null;
    reactions: number | null;
    comments: number | null;
    shares: number | null;
    impressions: number | null;
    reach: number | null;
    engagedUsers?: number | null;
    fetchedAt?: Date | string | null;
    createdAt?: Date | string | null;
}
/** Latest snapshot per Facebook post id (by fetchedAt, else createdAt). */
export declare function latestSnapshotsByPost<T extends SnapshotLike>(snapshots: T[]): Map<string, T>;
export declare function engagementTotal(s: SnapshotLike | null | undefined): number | null;
export declare function csvCell(value: string | number | null | undefined): string;
export declare function buildCsv(headers: string[], rows: Array<Array<string | number | null | undefined>>): string;
