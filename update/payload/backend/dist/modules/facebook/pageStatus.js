// Page connection statuses — keys match the Prisma enum PageConnectionStatus,
// labels are the exact Vietnamese strings shown in the UI.
export const PAGE_STATUS_LABEL_VI = {
    CONNECTED: "Đã kết nối",
    NOT_CONNECTED: "Chưa kết nối",
    AUTHENTICATING: "Đang xác thực",
    TOKEN_EXPIRED: "Token hết hạn",
    MISSING_PERMISSION: "Thiếu quyền truy cập",
    CONNECTION_ERROR: "Lỗi kết nối",
};
export function pageStatusLabel(status) {
    return PAGE_STATUS_LABEL_VI[status] ?? PAGE_STATUS_LABEL_VI.CONNECTION_ERROR;
}
/** A Page is publish-capable only when the user holds the CREATE_CONTENT task
 *  on it (and, when known, granted pages_manage_posts). Never assume. */
export function isPublishCapable(tasks, grantedPermissions) {
    if (!tasks?.includes("CREATE_CONTENT"))
        return false;
    if (grantedPermissions && grantedPermissions.length > 0 && !grantedPermissions.includes("pages_manage_posts")) {
        return false;
    }
    return true;
}
export function derivePageStatus(input) {
    if (!input.hasToken)
        return "NOT_CONNECTED";
    return isPublishCapable(input.tasks, input.grantedPermissions) ? "CONNECTED" : "MISSING_PERMISSION";
}
