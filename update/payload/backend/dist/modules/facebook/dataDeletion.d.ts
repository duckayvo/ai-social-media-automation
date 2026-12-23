export interface SignedRequestPayload {
    user_id?: string;
    algorithm?: string;
    issued_at?: number;
    [key: string]: unknown;
}
export declare function verifySignedRequest(signedRequest: string, appSecret: string): SignedRequestPayload | null;
export declare function deletionConfirmationCode(facebookUserId: string, appSecret: string): string;
/** Xoá tài khoản Facebook + Fanpage + token mã hoá của một facebookUserId
 *  trên mọi tổ chức (yêu cầu xoá dữ liệu của Meta áp dụng toàn hệ thống).
 *  Trả số tài khoản đã xoá. Dùng transaction khi DB hỗ trợ. */
export declare function deleteFacebookUserData(db: any, facebookUserId: string): Promise<number>;
