// Phase 6 — Meta Graph API insights client (server-side only).
// Each insights metric is requested separately so a deprecated/denied metric
// (Meta retires post_* metrics over time) never kills the others: a failed
// metric is reported unavailable with its Vietnamese reason, never zero-filled.
import { metaErrorFromBody, MetaApiError } from "../facebook/metaErrors.js";
import { parseEngagement, parseInsightsMetric } from "./analyticsLogic.js";
export const POST_INSIGHT_METRICS = [
    "post_impressions", "post_impressions_unique", "post_engaged_users",
];
export const PAGE_INSIGHT_METRICS = ["page_impressions", "page_post_engagements"];
export class MetaInsightsClient {
    graphApiVersion;
    fetchFn;
    timeoutMs;
    constructor(graphApiVersion, fetchFn = fetch, timeoutMs = Number(process.env.META_INSIGHTS_TIMEOUT_MS ?? 30000)) {
        this.graphApiVersion = graphApiVersion;
        this.fetchFn = fetchFn;
        this.timeoutMs = timeoutMs;
    }
    async get(path, params, pageToken) {
        const url = new URL("https://graph.facebook.com/" + this.graphApiVersion + path);
        for (const [k, v] of Object.entries(params))
            url.searchParams.set(k, v);
        let res;
        try {
            res = await this.fetchFn(url.toString(), {
                headers: { Authorization: "Bearer " + pageToken }, // token never in URL/logs
                signal: AbortSignal.timeout(this.timeoutMs),
            });
        }
        catch {
            throw new MetaApiError({ rawMessage: "Không kết nối được tới máy chủ Meta (lỗi mạng)" });
        }
        const body = await res.json().catch(() => null);
        const err = metaErrorFromBody(body, res.status);
        if (err)
            throw err;
        if (!res.ok)
            throw new MetaApiError({ httpStatus: res.status, rawMessage: "Meta trả về HTTP " + res.status });
        return body;
    }
    async fetchPostEngagement(facebookPostId, pageToken) {
        const body = await this.get("/" + encodeURIComponent(facebookPostId), {
            fields: "reactions.summary(true),comments.summary(true),shares",
        }, pageToken);
        return parseEngagement(body);
    }
    async metric(path, pageToken, metric, extra = {}) {
        try {
            const body = await this.get(path, { metric, ...extra }, pageToken);
            const value = parseInsightsMetric(body, metric);
            return value === null
                ? { value: null, unavailableReasonVi: "Meta không trả số liệu cho chỉ số " + metric }
                : { value, unavailableReasonVi: null };
        }
        catch (err) {
            if (err instanceof MetaApiError) {
                // Permission/deprecation errors make ONLY this metric unavailable.
                if (err.code === 190)
                    throw err; // token dead: caller marks page reauth
                return { value: null, unavailableReasonVi: err.messageVi };
            }
            throw err;
        }
    }
    fetchPostInsightMetric(facebookPostId, pageToken, metric) {
        return this.metric("/" + encodeURIComponent(facebookPostId) + "/insights", pageToken, metric);
    }
    fetchPageInsightMetric(pageId, pageToken, metric) {
        return this.metric("/" + encodeURIComponent(pageId) + "/insights", pageToken, metric, { period: "day" });
    }
}
