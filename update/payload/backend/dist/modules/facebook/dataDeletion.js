import { createHmac, timingSafeEqual } from "node:crypto";
function base64UrlDecode(value) {
    return Buffer.from(value.replace(/-/g, "+").replace(/_/g, "/"), "base64");
}
export function verifySignedRequest(signedRequest, appSecret) {
    if (!signedRequest || !appSecret)
        return null;
    const dot = signedRequest.indexOf(".");
    if (dot <= 0)
        return null;
    const encodedSig = signedRequest.slice(0, dot);
    const encodedPayload = signedRequest.slice(dot + 1);
    if (!encodedSig || !encodedPayload)
        return null;
    let payload;
    try {
        payload = JSON.parse(base64UrlDecode(encodedPayload).toString("utf8"));
    }
    catch {
        return null;
    }
    if ((payload.algorithm ?? "").toUpperCase() !== "HMAC-SHA256")
        return null;
    const expected = createHmac("sha256", appSecret).update(encodedPayload).digest();
    const given = base64UrlDecode(encodedSig);
    if (given.length !== expected.length || !timingSafeEqual(given, expected))
        return null;
    if (!payload.user_id || typeof payload.user_id !== "string")
        return null;
    return payload;
}
export function deletionConfirmationCode(facebookUserId, appSecret) {
    return createHmac("sha256", appSecret)
        .update("data-deletion:" + facebookUserId)
        .digest("hex")
        .slice(0, 24);
}
/** Xoá tài khoản Facebook + Fanpage + token mã hoá của một facebookUserId
 *  trên mọi tổ chức (yêu cầu xoá dữ liệu của Meta áp dụng toàn hệ thống).
 *  Trả số tài khoản đã xoá. Dùng transaction khi DB hỗ trợ. */
export async function deleteFacebookUserData(db, facebookUserId) {
    const accounts = await db.facebookAccount.findMany({
        where: { facebookUserId },
        select: { id: true, organizationId: true },
    });
    if (!accounts.length)
        return 0;
    const accountIds = accounts.map((a) => a.id);
    const run = async (tx) => {
        const pages = await tx.facebookPage.findMany({
            where: { facebookAccountId: { in: accountIds } },
            select: { id: true },
        });
        const pageIds = pages.map((p) => p.id);
        if (pageIds.length) {
            await tx.encryptedPageToken.deleteMany({ where: { facebookPageId: { in: pageIds } } });
            await tx.facebookPage.deleteMany({ where: { id: { in: pageIds } } });
        }
        await tx.facebookAccount.deleteMany({ where: { id: { in: accountIds } } });
        for (const account of accounts) {
            await tx.auditLog.create({
                data: {
                    organizationId: account.organizationId,
                    action: "facebook.data_deletion",
                    status: "SUCCESS",
                },
            }).catch(() => undefined);
        }
    };
    if (typeof db.$transaction === "function")
        await db.$transaction(run);
    else
        await run(db);
    return accounts.length;
}
