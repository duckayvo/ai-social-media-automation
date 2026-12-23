import { backoffDelayMs } from "../../utils/scheduler.js";
import { type QueueAdapter } from "../../queues/publishingQueue.js";
import { MetaPublisher } from "./metaPublisher.js";
type Db = any;
export interface PublishingDeps {
    publisher: () => MetaPublisher | null;
    queue: QueueAdapter;
    loadMediaBytes: (asset: Db) => Promise<Buffer>;
    encryptionKey: () => Buffer;
}
export declare const defaultDeps: PublishingDeps;
export declare class RetryablePublishError extends Error {
    readonly retryable = true;
    constructor(message: string);
}
export declare function scheduleToDto(s: Db): Db;
export declare function jobToDto(j: Db): Db;
export interface PublishOutcome {
    targetId: string;
    pageName: string;
    status: string;
    statusLabel: string;
    facebookPostId: string | null;
    facebookPostUrl: string | null;
    error: string | null;
}
/** Publish one target now. `job` row must already exist (publish-now creates
 *  one; the worker passes its scheduled job). */
export declare function publishTarget(db: Db, args: {
    organizationId: string;
    userId: string | null;
    targetId: string;
    job: Db;
    allowAutoRetry?: boolean;
}, deps?: PublishingDeps): Promise<PublishOutcome>;
/** POST /api/posts/:id/publish-now — validates every target first so a
 *  misconfigured Page blocks the batch before anything is posted. */
export declare function publishNow(db: Db, args: {
    organizationId: string;
    userId: string;
    postId: string;
    targetIds?: string[];
}, deps?: PublishingDeps): Promise<{
    results: PublishOutcome[];
} | null>;
/** POST /api/posts/:id/schedule — one schedule+job per target per occurrence.
 *  Recurring occurrences after the first get their own cloned post/target so
 *  each publish has its own status and Facebook post ID. */
export declare function schedulePost(db: Db, args: {
    organizationId: string;
    userId: string;
    postId: string;
    input: unknown;
}, deps?: PublishingDeps): Promise<{
    schedules: any[];
    warnings: string[];
} | null>;
export declare function listSchedules(db: Db, args: {
    organizationId: string;
    from?: string;
    to?: string;
    status?: string;
}): Promise<{
    schedules: any;
}>;
export declare function cancelSchedule(db: Db, args: {
    organizationId: string;
    userId: string;
    id: string;
}, deps?: PublishingDeps): Promise<{
    schedule: any;
} | null>;
export declare function rescheduleSchedule(db: Db, args: {
    organizationId: string;
    userId: string;
    id: string;
    input: unknown;
}, deps?: PublishingDeps): Promise<{
    schedule: any;
    warnings: string[];
} | null>;
export declare function retryJob(db: Db, args: {
    organizationId: string;
    userId: string;
    jobId: string;
    confirmUnknown?: boolean;
}, deps?: PublishingDeps): Promise<{
    job: any;
    warnings: string[];
} | null>;
export declare function retrySchedule(db: Db, args: {
    organizationId: string;
    userId: string;
    id: string;
    confirmUnknown?: boolean;
}, deps?: PublishingDeps): Promise<{
    job: any;
    warnings: string[];
} | null>;
export declare function listFailedJobs(db: Db, organizationId: string): Promise<{
    jobs: any;
}>;
export declare function listPublishingLogs(db: Db, organizationId: string, limit?: number): Promise<{
    logs: any;
}>;
export declare function setCampaignPaused(db: Db, args: {
    organizationId: string;
    userId: string;
    campaignId: string;
    paused: boolean;
}, deps?: PublishingDeps): Promise<{
    campaign: {
        id: any;
        name: any;
        isPaused: boolean;
    };
    affectedSchedules: any;
    warnings: string[];
} | null>;
/** Worker entry: execute one queued job from PostgreSQL truth. */
export declare function executeJob(db: Db, jobId: string, deps?: PublishingDeps): Promise<PublishOutcome | {
    skipped: boolean;
    status: any;
    error?: undefined;
} | {
    status: string;
    error: string;
    skipped?: undefined;
}>;
/** On worker start: re-enqueue every QUEUED job (overdue ones run immediately).
 *  Deterministic BullMQ jobIds make this safe against duplicates. */
export declare function reconcileQueuedJobs(db: Db, deps?: PublishingDeps): Promise<{
    totalQueued: any;
    enqueued: number;
    overdue: number;
    warnings: string[];
}>;
export { backoffDelayMs };
