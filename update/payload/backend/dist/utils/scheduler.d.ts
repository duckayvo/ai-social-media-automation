export declare const DEFAULT_TIMEZONE = "Asia/Ho_Chi_Minh";
export declare function idempotencyKey(postId: string, pageId: string, scheduledAtISO: string): string;
export declare function backoffDelayMs(attempt: number, baseMs?: number, capMs?: number): number;
export declare const PUBLISH_JOB_OPTIONS: {
    readonly attempts: 5;
    readonly backoff: {
        readonly type: "exponential";
        readonly delay: 30000;
    };
    readonly removeOnComplete: {
        readonly count: 1000;
    };
    readonly removeOnFail: {
        readonly count: 5000;
    };
};
export declare function isValidTimezone(tz: string): boolean;
