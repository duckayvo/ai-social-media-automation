import { Queue } from "bullmq";
export declare function insightsSyncIntervalMs(env?: NodeJS.ProcessEnv): number;
export declare function getInsightsQueue(): Queue;
/** Register (or refresh) the repeatable sync job. Deterministic jobId keeps
 *  restarts from stacking duplicate schedules. */
export declare function scheduleInsightsSync(): Promise<{
    scheduled: boolean;
    messageVi: string;
}>;
