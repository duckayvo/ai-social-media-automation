export declare const PAGE_STATUS_LABEL_VI: {
    readonly CONNECTED: "Đã kết nối";
    readonly NOT_CONNECTED: "Chưa kết nối";
    readonly AUTHENTICATING: "Đang xác thực";
    readonly TOKEN_EXPIRED: "Token hết hạn";
    readonly MISSING_PERMISSION: "Thiếu quyền truy cập";
    readonly CONNECTION_ERROR: "Lỗi kết nối";
};
export type PageStatusKey = keyof typeof PAGE_STATUS_LABEL_VI;
export declare function pageStatusLabel(status: string): string;
/** A Page is publish-capable only when the user holds the CREATE_CONTENT task
 *  on it (and, when known, granted pages_manage_posts). Never assume. */
export declare function isPublishCapable(tasks: string[] | null | undefined, grantedPermissions?: string[] | null): boolean;
export declare function derivePageStatus(input: {
    hasToken: boolean;
    tasks?: string[] | null;
    grantedPermissions?: string[] | null;
}): PageStatusKey;
