import { Queue } from "bullmq";
export interface PublishJobData {
    jobId: string;
    scheduleId: string | null;
    postId: string;
    targetId: string;
    pageId: string;
    organizationId: string;
    scheduledAt: string;
    timezone: string;
    idempotencyKey: string;
}
export declare function getPublishingQueue(): Queue<PublishJobData>;
export interface QueueAdapter {
    enqueue(data: PublishJobData, delayMs: number): Promise<void>;
    remove(jobId: string): Promise<void>;
    health(): Promise<{
        ok: boolean;
        messageVi: string;
    }>;
}
export declare const bullQueueAdapter: QueueAdapter;
/** Bản Windows: không Redis — job nằm trong SQLite, scheduler trong tiến
 *  trình backend quét DB và đăng khi đến hạn (desktopScheduler). Enqueue là
 *  no-op vì DB đã là nguồn sự thật. */
export declare const desktopQueueAdapter: QueueAdapter;
export declare function getQueueAdapter(env?: NodeJS.ProcessEnv): QueueAdapter;
/** Legacy Phase 1 helper kept for compatibility; Phase 5 service uses the adapter. */
export declare function enqueuePublishJob(input: Omit<PublishJobData, "idempotencyKey" | "jobId" | "scheduleId" | "targetId">): Promise<string>;
