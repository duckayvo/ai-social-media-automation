import { type Engagement } from "./analyticsLogic.js";
export declare const POST_INSIGHT_METRICS: readonly ["post_impressions", "post_impressions_unique", "post_engaged_users"];
export declare const PAGE_INSIGHT_METRICS: readonly ["page_impressions", "page_post_engagements"];
export interface MetricResult {
    value: number | null;
    unavailableReasonVi: string | null;
}
export interface InsightsClient {
    fetchPostEngagement(facebookPostId: string, pageToken: string): Promise<Engagement>;
    fetchPostInsightMetric(facebookPostId: string, pageToken: string, metric: string): Promise<MetricResult>;
    fetchPageInsightMetric(pageId: string, pageToken: string, metric: string): Promise<MetricResult>;
}
type FetchFn = typeof fetch;
export declare class MetaInsightsClient implements InsightsClient {
    private graphApiVersion;
    private fetchFn;
    private timeoutMs;
    constructor(graphApiVersion: string, fetchFn?: FetchFn, timeoutMs?: number);
    private get;
    fetchPostEngagement(facebookPostId: string, pageToken: string): Promise<Engagement>;
    private metric;
    fetchPostInsightMetric(facebookPostId: string, pageToken: string, metric: string): Promise<MetricResult>;
    fetchPageInsightMetric(pageId: string, pageToken: string, metric: string): Promise<MetricResult>;
}
export {};
