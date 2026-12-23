export declare const RATE_LIMIT_CODES: Set<number>;
export type PublishKind = "feed" | "photo" | "album" | "video";
export interface MediaKindInfo {
    id: string;
    mediaType: string;
}
/** Decide the Graph API flow from attached media. Mixed video+image is rejected
 *  honestly instead of silently dropping files. */
export declare function classifyPublish(media: MediaKindInfo[]): PublishKind;
export declare function validatePublishContent(input: {
    body: string;
    linkUrl?: string | null;
    media: MediaKindInfo[];
}): PublishKind;
/** Form fields for POST /{page-id}/feed (text/link, and album via attached_media). */
export declare function buildFeedParams(input: {
    body: string;
    linkUrl?: string | null;
    attachedMediaIds?: string[];
}): Record<string, string>;
/** Caption for a single photo/video post. CTA text has no direct Graph field for
 *  organic Page posts, so it is appended only when the user wrote it — never invented. */
export declare function buildCaption(body: string, ctaText?: string | null, linkUrl?: string | null): string;
/** Extract a valid Meta object ID. Anything else is NOT a success. */
export declare function parsePublishId(body: unknown): string | null;
export interface ClassifiedMetaError {
    targetStatus: "FAILED" | "NEEDS_REAUTH";
    retryable: boolean;
    messageVi: string;
}
export declare function classifyMetaError(code: number | null, rawMessage?: string): ClassifiedMetaError;
export declare const AMBIGUOUS_MESSAGE_VI: string;
/** "2027-01-01T09:00" in Asia/Ho_Chi_Minh -> 2027-01-01T02:00:00Z. */
export declare function zonedLocalToUtc(local: string, timeZone: string): Date;
/** Accept either an ISO instant (with Z/offset) or a wall-clock local time + timezone. */
export declare function parseScheduleInstant(input: {
    scheduledAt?: unknown;
    timezone?: unknown;
}, now?: Date): {
    utc: Date;
    timezone: string;
};
export declare function scheduleDelayMs(scheduledAt: Date, now?: Date): number;
export interface RecurrenceRule {
    frequency: "daily" | "weekly";
    interval: number;
    count: number;
}
export declare function validateRecurrence(raw: unknown): RecurrenceRule | null;
/** Expand occurrences keeping the same wall-clock time in the timezone
 *  (adding calendar days to the local date, then converting each to UTC). */
export declare function expandRecurrence(firstUtc: Date, timezone: string, rule: RecurrenceRule | null): Date[];
export declare function maxPublishAttempts(env?: Record<string, string | undefined>): number;
