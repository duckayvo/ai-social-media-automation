import { randomBytes, timingSafeEqual } from "node:crypto";
import { env, isProduction } from "../config/env.js";
// Phase 8: phiên đăng nhập chuyển từ localStorage sang cookie HttpOnly.
// - asma_session: JWT, HttpOnly (JavaScript không đọc được), SameSite=Lax,
//   Secure ở production/HTTPS.
// - asma_csrf: token CSRF đọc được bởi frontend (double-submit): mọi request
//   ghi dữ liệu bằng cookie phải gửi header X-CSRF-Token khớp cookie này.
// Bearer token vẫn được chấp nhận cho API client/test (không có bề mặt CSRF).
export const SESSION_COOKIE = "asma_session";
export const CSRF_COOKIE = "asma_csrf";
export const CSRF_HEADER = "x-csrf-token";
export function parseCookies(header) {
    const out = {};
    if (!header)
        return out;
    for (const part of header.split(";")) {
        const i = part.indexOf("=");
        if (i <= 0)
            continue;
        const name = part.slice(0, i).trim();
        try {
            out[name] = decodeURIComponent(part.slice(i + 1).trim());
        }
        catch {
            out[name] = part.slice(i + 1).trim();
        }
    }
    return out;
}
export function sessionMaxAgeSeconds(expiresIn = env.jwtExpiresIn) {
    const m = /^(\d+)([smhd])$/.exec(expiresIn.trim());
    if (!m)
        return 12 * 3600;
    const n = Number(m[1]);
    return n * { s: 1, m: 60, h: 3600, d: 86400 }[m[2]];
}
function isHttps(req) {
    return req.secure || req.header("x-forwarded-proto") === "https";
}
function cookie(name, value, opts) {
    const parts = [
        `${name}=${encodeURIComponent(value)}`,
        "Path=/",
        `Max-Age=${opts.maxAge}`,
        "SameSite=Lax",
    ];
    if (opts.httpOnly)
        parts.push("HttpOnly");
    if (opts.secure)
        parts.push("Secure");
    return parts.join("; ");
}
/** Đặt cookie phiên + CSRF sau đăng nhập. Trả về CSRF token cho frontend. */
export function setSessionCookies(req, res, jwtToken) {
    const csrf = randomBytes(32).toString("base64url");
    const secure = isProduction() || isHttps(req);
    const maxAge = sessionMaxAgeSeconds();
    res.append("Set-Cookie", cookie(SESSION_COOKIE, jwtToken, { httpOnly: true, maxAge, secure }));
    res.append("Set-Cookie", cookie(CSRF_COOKIE, csrf, { maxAge, secure }));
    return csrf;
}
export function clearSessionCookies(req, res) {
    const secure = isProduction() || isHttps(req);
    res.append("Set-Cookie", cookie(SESSION_COOKIE, "", { httpOnly: true, maxAge: 0, secure }));
    res.append("Set-Cookie", cookie(CSRF_COOKIE, "", { maxAge: 0, secure }));
}
export function csrfMatches(req) {
    const cookies = parseCookies(req.header("cookie"));
    const expected = cookies[CSRF_COOKIE] ?? "";
    const given = req.header(CSRF_HEADER) ?? "";
    if (!expected || !given || expected.length !== given.length)
        return false;
    return timingSafeEqual(Buffer.from(expected), Buffer.from(given));
}
export const MUTATING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);
