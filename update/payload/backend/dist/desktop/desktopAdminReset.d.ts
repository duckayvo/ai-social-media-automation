export declare const ADMIN_RESET_CODE_FILE = "ma-dat-lai-mat-khau.txt";
export declare const ADMIN_RESET_STATE_FILE = "admin-reset.json";
export declare const ADMIN_RESET_TTL_MS: number;
export declare const ADMIN_RESET_MAX_ATTEMPTS = 5;
export declare function adminResetCodeFilePath(appDataDir: string): string;
/** Sinh mã mới (mã cũ bị thay thế), ghi mã rõ vào tệp trong app-data để
 *  người ngồi trước máy mở đọc; trạng thái chỉ giữ bản băm. */
export declare function requestAdminReset(appDataDir: string, now?: Date): {
    codeFile: string;
    expiresAt: string;
};
export type AdminResetVerify = {
    ok: true;
} | {
    ok: false;
    reason: "no_code" | "expired" | "wrong_code" | "too_many_attempts";
    attemptsLeft?: number;
};
/** Kiểm tra mã; mỗi lần sai tăng bộ đếm, quá số lần cho phép thì huỷ mã. */
export declare function verifyAdminResetCode(appDataDir: string, code: string, now?: Date): AdminResetVerify;
/** Xoá mã + trạng thái sau khi dùng thành công/hết hạn/bị huỷ. */
export declare function clearAdminReset(appDataDir: string): void;
