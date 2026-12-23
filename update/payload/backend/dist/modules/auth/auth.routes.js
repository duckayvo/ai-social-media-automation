import { Router } from "express";
import { z } from "zod";
import jwt from "jsonwebtoken";
import { getPrisma, databaseConfigured } from "../../config/prisma.js";
import { env } from "../../config/env.js";
import { hashPassword, verifyPassword } from "../../utils/password.js";
import { requireAuth } from "../../middleware/auth.js";
import { loginGuard } from "../../utils/loginGuard.js";
import { setSessionCookies, clearSessionCookies, csrfMatches, parseCookies, SESSION_COOKIE } from "../../utils/session.js";
// Hash giả đúng định dạng để thời gian phản hồi khi email không tồn tại
// tương đương khi sai mật khẩu (chống dò email qua thời gian).
const DUMMY_HASH = "scrypt$16384$8$1$" + Buffer.alloc(16).toString("base64") + "$" + Buffer.alloc(64).toString("base64");
export const authRouter = Router();
const registerSchema = z.object({
    email: z.string().email("Email không hợp lệ"),
    password: z.string().min(10, "Mật khẩu phải có ít nhất 10 ký tự, gồm cả chữ và số").max(128),
    fullName: z.string().min(2, "Vui lòng nhập họ tên"),
    organizationName: z.string().min(2, "Vui lòng nhập tên tổ chức"),
});
const loginSchema = z.object({ email: z.string().email().max(254), password: z.string().min(1).max(128) });
function unavailable(res) {
    if (!databaseConfigured() || !env.jwtSecret) {
        res.status(503).json({ error: "Máy chủ chưa cấu hình cơ sở dữ liệu/JWT_SECRET. Xem DEPLOYMENT.md." });
        return true;
    }
    return false;
}
authRouter.post("/register", async (req, res) => {
    if ((process.env.DESKTOP_MODE ?? "").toLowerCase() === "true") {
        res.status(403).json({ error: "Bản Windows dùng một tổ chức duy nhất trên máy này. Tài khoản quản trị được tạo ở màn hình thiết lập lần đầu." });
        return;
    }
    if (unavailable(res))
        return;
    const parsed = registerSchema.safeParse(req.body);
    if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message ?? "Dữ liệu không hợp lệ" });
        return;
    }
    const password = parsed.data.password;
    const fullName = parsed.data.fullName;
    const organizationName = parsed.data.organizationName;
    const email = parsed.data.email.trim().toLowerCase();
    const prisma = await getPrisma();
    const existing = await prisma.user.findUnique({ where: { email } });
    if (existing) {
        res.status(409).json({ error: "Email đã được đăng ký" });
        return;
    }
    const passwordHash = await hashPassword(password);
    // First user of a new organization becomes its ADMIN. Organization isolation starts here.
    const result = await prisma.$transaction(async (tx) => {
        const org = await tx.organization.create({ data: { name: organizationName } });
        const user = await tx.user.create({ data: { email, passwordHash, fullName } });
        await tx.organizationMember.create({ data: { organizationId: org.id, userId: user.id, role: "ADMIN" } });
        await tx.auditLog.create({ data: { organizationId: org.id, userId: user.id, action: "auth.register", status: "SUCCESS" } });
        return { org, user };
    });
    res.status(201).json({ message: "Đăng ký thành công. Vui lòng đăng nhập.", userId: result.user.id, organizationId: result.org.id });
});
authRouter.post("/login", async (req, res) => {
    if (unavailable(res))
        return;
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
        res.status(400).json({ error: "Email hoặc mật khẩu không hợp lệ" });
        return;
    }
    const email = parsed.data.email.trim().toLowerCase();
    const locked = loginGuard.lockedForSeconds(req.ip ?? "", email);
    if (locked > 0) {
        res.status(429).json({ error: "Đăng nhập sai quá nhiều lần. Vui lòng thử lại sau " + Math.ceil(locked / 60) + " phút." });
        return;
    }
    const prisma = await getPrisma();
    const user = await prisma.user.findUnique({
        where: { email },
        include: { memberships: { where: { deletedAt: null }, take: 1 } },
    });
    const passwordOk = await verifyPassword(parsed.data.password, user?.passwordHash ?? DUMMY_HASH);
    if (!user || user.deletedAt || !passwordOk) {
        loginGuard.recordFailure(req.ip ?? "", email);
        res.status(401).json({ error: "Email hoặc mật khẩu không đúng" });
        return;
    }
    loginGuard.recordSuccess(req.ip ?? "", email);
    const member = user.memberships[0];
    if (!member) {
        res.status(403).json({ error: "Tài khoản chưa thuộc tổ chức nào" });
        return;
    }
    const token = jwt.sign({ userId: user.id, organizationId: member.organizationId, role: member.role, email: user.email }, env.jwtSecret, { expiresIn: env.jwtExpiresIn, algorithm: "HS256" });
    await prisma.auditLog.create({ data: { organizationId: member.organizationId, userId: user.id, action: "auth.login", status: "SUCCESS" } });
    // Phase 8: JWT chỉ nằm trong cookie HttpOnly, không trả về body nữa.
    const csrfToken = setSessionCookies(req, res, token);
    res.json({ csrfToken, user: { id: user.id, email: user.email, fullName: user.fullName, role: member.role, organizationId: member.organizationId } });
});
authRouter.get("/me", requireAuth, (req, res) => { res.json({ user: req.auth }); });
// Đăng xuất: xoá cookie phiên + CSRF. Nếu đang có cookie phiên thì bắt buộc
// CSRF khớp (chống trang khác ép đăng xuất); phiên đã hết hạn vẫn xoá được.
authRouter.post("/logout", (req, res) => {
    const hasSession = Boolean(parseCookies(req.header("cookie"))[SESSION_COOKIE]);
    const bearer = (req.header("authorization") ?? "").startsWith("Bearer ");
    if (hasSession && !bearer && !csrfMatches(req)) {
        res.status(403).json({ error: "Thiếu hoặc sai mã CSRF. Vui lòng tải lại trang rồi thử lại." });
        return;
    }
    clearSessionCookies(req, res);
    res.json({ message: "Đã đăng xuất" });
});
