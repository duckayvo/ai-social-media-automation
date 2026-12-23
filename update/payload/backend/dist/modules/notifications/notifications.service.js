export const NOTIFICATION_LABELS = {
    POST_PUBLISHED: "Đăng bài thành công",
    POST_FAILED: "Đăng bài thất bại",
    TOKEN_EXPIRED: "Token hết hạn",
    PERMISSION_LOST: "Mất quyền truy cập",
    JOB_DELAYED: "Lịch đăng bị chậm",
    MEDIA_UPLOAD_FAILED: "Tải media thất bại",
    AI_GENERATION_FAILED: "Tạo nội dung AI thất bại",
    SYSTEM: "Hệ thống",
};
function visibleTo(userId) {
    return [{ userId: null }, { userId }];
}
export async function listNotifications(db, args) {
    const where = { organizationId: args.organizationId, OR: visibleTo(args.userId) };
    if (args.unreadOnly)
        where.isRead = false;
    const rows = await db.notification.findMany({
        where, orderBy: { createdAt: "desc" },
        take: Math.min(100, Math.max(1, Math.floor(args.limit ?? 50) || 50)),
    });
    const unreadCount = await db.notification.count({
        where: { organizationId: args.organizationId, OR: visibleTo(args.userId), isRead: false },
    });
    return {
        unreadCount,
        notifications: rows.map((n) => ({
            id: n.id, type: n.type, typeLabel: NOTIFICATION_LABELS[n.type] ?? n.type,
            titleVi: n.titleVi, bodyVi: n.bodyVi, isRead: n.isRead,
            createdAt: new Date(n.createdAt).toISOString(),
        })),
    };
}
export async function markNotificationRead(db, args) {
    const result = await db.notification.updateMany({
        where: { id: args.id, organizationId: args.organizationId, OR: visibleTo(args.userId) },
        data: { isRead: true },
    });
    return (result?.count ?? 0) > 0;
}
export async function markAllNotificationsRead(db, args) {
    const result = await db.notification.updateMany({
        where: { organizationId: args.organizationId, OR: visibleTo(args.userId), isRead: false },
        data: { isRead: true },
    });
    return result?.count ?? 0;
}
export async function listActivityLogs(db, args) {
    const page = Math.max(1, Math.floor(args.page ?? 1) || 1);
    const pageSize = Math.min(100, Math.max(1, Math.floor(args.pageSize ?? 50) || 50));
    const where = { organizationId: args.organizationId };
    if (args.action)
        where.action = args.action;
    if (args.status)
        where.status = args.status;
    const total = await db.auditLog.count({ where });
    const rows = await db.auditLog.findMany({
        where, orderBy: { createdAt: "desc" },
        skip: (page - 1) * pageSize, take: pageSize,
    });
    const userIds = [...new Set(rows.map((r) => r.userId).filter(Boolean))];
    const pageIds = [...new Set(rows.map((r) => r.facebookPageId).filter(Boolean))];
    const users = userIds.length
        ? await db.user.findMany({ where: { id: { in: userIds } } }) : [];
    const pages = pageIds.length
        ? await db.facebookPage.findMany({ where: { id: { in: pageIds } } }) : [];
    const userById = new Map(users.map((u) => [u.id, u]));
    const pageById = new Map(pages.map((p) => [p.id, p]));
    return {
        total, page, pageSize,
        logs: rows.map((r) => ({
            id: r.id,
            createdAt: new Date(r.createdAt).toISOString(),
            userName: r.userId ? (userById.get(r.userId)?.fullName ?? userById.get(r.userId)?.email ?? "Người dùng đã xoá") : "Hệ thống",
            pageName: r.facebookPageId ? (pageById.get(r.facebookPageId)?.name ?? null) : null,
            action: r.action, status: r.status,
            errorVi: r.status === "FAILED"
                ? (typeof r.details?.messageVi === "string" ? r.details.messageVi
                    : typeof r.details?.reason === "string" ? r.details.reason : "Thao tác thất bại (xem chi tiết)")
                : null,
            details: r.details ?? null,
        })),
    };
}
