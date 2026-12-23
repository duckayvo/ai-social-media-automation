import type { NextFunction, Request, Response } from "express";
import jwt from "jsonwebtoken";
import { env } from "../config/env.js";
import { hasPermission, type Permission } from "../utils/rbac.js";
import { assertSameOrganization } from "../utils/tenant.js";
import { parseCookies, csrfMatches, SESSION_COOKIE, MUTATING_METHODS } from "../utils/session.js";
export interface AuthUser { userId: string; organizationId: string; role: string; email: string }
declare global { namespace Express { interface Request { auth?: AuthUser } } }
export function requireAuth(req: Request, res: Response, next: NextFunction): void {
  const header = req.header("authorization") ?? "";
  const bearer = header.startsWith("Bearer ") ? header.slice(7) : "";
  // Phase 8: ưu tiên Bearer (API client/test), nếu không có thì cookie HttpOnly.
  const token = bearer || parseCookies(req.header("cookie"))[SESSION_COOKIE] || "";
  const viaCookie = !bearer && Boolean(token);
  if (!token || !env.jwtSecret) { res.status(401).json({ error: "Chưa đăng nhập hoặc phiên đã hết hạn" }); return; }
  // CSRF double-submit: request ghi dữ liệu xác thực bằng cookie phải kèm
  // header X-CSRF-Token khớp cookie asma_csrf.
  if (viaCookie && MUTATING_METHODS.has(req.method) && !csrfMatches(req)) {
    res.status(403).json({ error: "Thiếu hoặc sai mã CSRF. Vui lòng tải lại trang rồi thử lại." }); return;
  }
  try {
    const payload = jwt.verify(token, env.jwtSecret, { algorithms: ["HS256"] }) as Partial<AuthUser>;
    if (!payload.userId || !payload.organizationId || !payload.role || !payload.email) throw new Error("claims");
    req.auth = payload as AuthUser; next();
  }
  catch { res.status(401).json({ error: "Phiên đăng nhập không hợp lệ hoặc đã hết hạn" }); }
}
export function requirePermission(permission: Permission) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!req.auth) { res.status(401).json({ error: "Chưa đăng nhập" }); return; }
    if (!hasPermission(req.auth.role, permission)) { res.status(403).json({ error: "Bạn không có quyền thực hiện thao tác này" }); return; }
    next();
  };
}
// Tenant guard for routes carrying :organizationId — cross-organization access is denied (Super Admin excepted, audit-logged).
export function requireSameOrganization(req: Request, res: Response, next: NextFunction): void {
  if (!req.auth) { res.status(401).json({ error: "Chưa đăng nhập" }); return; }
  if (req.auth.role !== "SUPER_ADMIN" && !assertSameOrganization(req.auth.organizationId, req.params.organizationId)) {
    res.status(403).json({ error: "Không có quyền truy cập dữ liệu của tổ chức khác" }); return;
  }
  next();
}
