// Phase 6 (Module 11) — in-app notification generator shared by modules.
// Best-effort: a notification failure must never break the main operation.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = any;
export type NotificationKind =
  | "POST_PUBLISHED" | "POST_FAILED" | "TOKEN_EXPIRED" | "PERMISSION_LOST"
  | "JOB_DELAYED" | "MEDIA_UPLOAD_FAILED" | "AI_GENERATION_FAILED" | "SYSTEM";

export async function createNotification(
  db: Db, organizationId: string, type: NotificationKind, titleVi: string, bodyVi?: string,
  userId?: string | null,
): Promise<void> {
  try {
    await db.notification?.create({
      data: { organizationId, userId: userId ?? null, type, titleVi, bodyVi: bodyVi ?? null },
    });
  } catch { /* best-effort */ }
}
