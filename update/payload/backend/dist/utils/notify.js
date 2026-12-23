export async function createNotification(db, organizationId, type, titleVi, bodyVi, userId) {
    try {
        await db.notification?.create({
            data: { organizationId, userId: userId ?? null, type, titleVi, bodyVi: bodyVi ?? null },
        });
    }
    catch { /* best-effort */ }
}
