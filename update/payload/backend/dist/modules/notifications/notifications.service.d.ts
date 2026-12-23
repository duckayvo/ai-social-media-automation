type Db = any;
export declare const NOTIFICATION_LABELS: Record<string, string>;
export declare function listNotifications(db: Db, args: {
    organizationId: string;
    userId: string;
    unreadOnly?: boolean;
    limit?: number;
}): Promise<{
    unreadCount: any;
    notifications: {
        id: any;
        type: any;
        typeLabel: string;
        titleVi: any;
        bodyVi: any;
        isRead: any;
        createdAt: string;
    }[];
}>;
export declare function markNotificationRead(db: Db, args: {
    organizationId: string;
    userId: string;
    id: string;
}): Promise<boolean>;
export declare function markAllNotificationsRead(db: Db, args: {
    organizationId: string;
    userId: string;
}): Promise<number>;
export declare function listActivityLogs(db: Db, args: {
    organizationId: string;
    action?: string;
    status?: string;
    page?: number;
    pageSize?: number;
}): Promise<{
    total: any;
    page: number;
    pageSize: number;
    logs: {
        id: any;
        createdAt: string;
        userName: any;
        pageName: any;
        action: any;
        status: any;
        errorVi: any;
        details: any;
    }[];
}>;
export {};
