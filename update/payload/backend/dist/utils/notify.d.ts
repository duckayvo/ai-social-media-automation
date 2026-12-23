type Db = any;
export type NotificationKind = "POST_PUBLISHED" | "POST_FAILED" | "TOKEN_EXPIRED" | "PERMISSION_LOST" | "JOB_DELAYED" | "MEDIA_UPLOAD_FAILED" | "AI_GENERATION_FAILED" | "SYSTEM";
export declare function createNotification(db: Db, organizationId: string, type: NotificationKind, titleVi: string, bodyVi?: string, userId?: string | null): Promise<void>;
export {};
