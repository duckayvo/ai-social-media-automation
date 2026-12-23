// API riêng của bản Windows: trạng thái, thiết lập lần đầu (tạo tổ chức +
// quản trị viên, không mật khẩu mặc định), cài đặt Meta/AI nhập trong app.
import { Router } from "express";
import { z } from "zod";
import jwt from "jsonwebtoken";
import { getPrisma } from "../config/prisma.js";
import { env } from "../config/env.js";
import { hashPassword } from "../utils/password.js";
import { requireAuth, requirePermission } from "../middleware/auth.js";
import { setSessionCookies } from "../utils/session.js";
import { DESKTOP_BANNER_VI, desktopOAuthRedirectUri, isDesktopMode } from "./desktopConfig.js";
import { getDesktopPaths } from "./desktopBootstrap.js";
import {
  applyDesktopSettingsToEnv, loadDesktopSettings, maskedDesktopSettings,
  saveDesktopSettings, type DesktopSettings,
} from "./desktopSettings.js";
import { countOverdueJobs } from "./desktopScheduler.js";

export const desktopRouter = Router();

function desktopOnly(_req: unknown, res: { status: (n: number) => { json: (b: unknown) => void } }, next: () => void): void {
  if (!isDesktopMode()) { res.status(404).json({ error: "Không tìm thấy tài nguyên" }); return; }
  next();
}

async function userCount(): Promise<number> {
  const db = await getPrisma();
  return db.user.count({ where: { deletedAt: null } });
}

desktopRouter.get("/status", desktopOnly, async (_req, res) => {
  let setupRequired = false;
  let overdueJobs = 0;
  try {
    setupRequired = (await userCount()) === 0;
    if (!setupRequired) overdueJobs = await countOverdueJobs(await getPrisma());
  } catch { /* DB chưa sẵn sàng: frontend hiện lỗi qua /api/health */ }
  res.json({
    desktop: true,
    bannerVi: DESKTOP_BANNER_VI,
    setupRequired,
    overdueJobs,
    oauthRedirectUri: desktopOAuthRedirectUri(),
    appDataDir: getDesktopPaths()?.appDataDir ?? null,
  });
});

const setupSchema = z.object({
  fullName: z.string().min(2, "Vui lòng nhập họ tên"),
  email: z.string().email("Email không hợp lệ").max(254),
  password: z.string().min(10, "Mật khẩu phải dài ít nhất 10 ký tự").max(128)
    .regex(/[A-Za-z]/, "Mật khẩu cần có chữ").regex(/[0-9]/, "Mật khẩu cần có số"),
  organizationName: z.string().min(2, "Vui lòng nhập tên thương hiệu/tổ chức").max(120),
});

desktopRouter.post("/setup", desktopOnly, async (req, res) => {
  const existing = await userCount().catch(() => -1);
  if (existing < 0) {
    res.status(503).json({ error: "Chưa mở được cơ sở dữ liệu trên máy. Hãy thoát hẳn app rồi mở lại." });
    return;
  }
  if (existing !== 0) {
    res.status(409).json({ error: "App đã được thiết lập. Hãy đăng nhập bằng tài khoản quản trị đã tạo." });
    return;
  }
  const parsed = setupSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? "Dữ liệu không hợp lệ" });
    return;
  }
  const { fullName, organizationName } = parsed.data;
  const email = parsed.data.email.trim().toLowerCase();
  const passwordHash = await hashPassword(parsed.data.password);
  const db = await getPrisma();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const result = await db.$transaction(async (tx: any) => {
    const org = await tx.organization.create({ data: { name: organizationName } });
    const user = await tx.user.create({ data: { email, passwordHash, fullName } });
    await tx.organizationMember.create({
      data: { organizationId: org.id, userId: user.id, role: "SUPER_ADMIN" },
    });
    await tx.auditLog.create({
      data: { organizationId: org.id, userId: user.id, action: "desktop.setup", status: "SUCCESS" },
    });
    return { org, user };
  });
  const token = jwt.sign(
    { userId: result.user.id, organizationId: result.org.id, role: "SUPER_ADMIN", email },
    env.jwtSecret, { expiresIn: env.jwtExpiresIn as never, algorithm: "HS256" },
  );
  const csrfToken = setSessionCookies(req, res, token);
  res.status(201).json({
    csrfToken,
    user: { id: result.user.id, email, fullName, role: "SUPER_ADMIN", organizationId: result.org.id },
    message: "Thiết lập xong. Tiếp theo: vào Cài đặt hệ thống nhập Meta App ID/Secret để kết nối Fanpage.",
  });
});

function settingsKey(): Buffer {
  return Buffer.from(process.env.TOKEN_ENCRYPTION_KEY ?? "", "base64");
}

desktopRouter.get("/settings", desktopOnly, requireAuth, requirePermission("settings:manage"), (_req, res) => {
  const paths = getDesktopPaths();
  if (!paths) { res.status(503).json({ error: "Bản Windows chưa khởi tạo xong thư mục dữ liệu" }); return; }
  res.json({
    settings: maskedDesktopSettings(loadDesktopSettings(paths.settingsFile, settingsKey())),
    oauthRedirectUri: desktopOAuthRedirectUri(),
    appDataDir: paths.appDataDir,
  });
});

const settingsSchema = z.object({
  metaAppId: z.string().max(64).optional(),
  metaAppSecret: z.string().max(256).optional(), // rỗng = giữ nguyên; "CLEAR" = xoá
  metaGraphApiVersion: z.string().regex(/^v\d+\.\d+$/, "Phiên bản Graph API phải dạng v21.0").optional(),
  includeReadInsights: z.boolean().optional(),
  aiApiKey: z.string().max(512).optional(),
  aiModel: z.string().max(128).optional(),
  aiBaseUrl: z.string().max(512).optional(),
});

desktopRouter.put("/settings", desktopOnly, requireAuth, requirePermission("settings:manage"), async (req, res) => {
  const paths = getDesktopPaths();
  if (!paths) { res.status(503).json({ error: "Bản Windows chưa khởi tạo xong thư mục dữ liệu" }); return; }
  const parsed = settingsSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? "Dữ liệu không hợp lệ" });
    return;
  }
  const key = settingsKey();
  const current = loadDesktopSettings(paths.settingsFile, key);
  const next: DesktopSettings = { ...current };
  const d = parsed.data;
  if (d.metaAppId !== undefined) next.metaAppId = d.metaAppId.trim() || undefined;
  if (d.metaGraphApiVersion !== undefined) next.metaGraphApiVersion = d.metaGraphApiVersion;
  if (d.includeReadInsights !== undefined) next.includeReadInsights = d.includeReadInsights;
  if (d.aiModel !== undefined) next.aiModel = d.aiModel.trim() || undefined;
  if (d.aiBaseUrl !== undefined) next.aiBaseUrl = d.aiBaseUrl.trim() || undefined;
  for (const field of ["metaAppSecret", "aiApiKey"] as const) {
    const value = d[field]?.trim();
    if (value === "CLEAR") next[field] = undefined;
    else if (value) next[field] = value;
  }
  saveDesktopSettings(paths.settingsFile, key, next);
  applyDesktopSettingsToEnv(next);
  if (!next.metaAppSecret) delete process.env.META_APP_SECRET;
  if (!next.aiApiKey) delete process.env.AI_API_KEY;
  const db = await getPrisma().catch(() => null);
  await db?.auditLog.create({
    data: { organizationId: req.auth!.organizationId, userId: req.auth!.userId,
      action: "desktop.settings.update", status: "SUCCESS" },
  }).catch(() => undefined);
  res.json({
    settings: maskedDesktopSettings(next),
    message: "Đã lưu cài đặt (mã hoá trên máy này). Secret không hiển thị lại.",
  });
});
