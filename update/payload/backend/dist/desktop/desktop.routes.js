// API riêng của bản Windows: trạng thái, thiết lập lần đầu (tạo tổ chức +
// quản trị viên, không mật khẩu mặc định), cài đặt Meta/AI nhập trong app.
import { Router } from "express";
import rateLimit from "express-rate-limit";
import { z } from "zod";
import jwt from "jsonwebtoken";
import { getPrisma } from "../config/prisma.js";
import { env } from "../config/env.js";
import { hashPassword } from "../utils/password.js";
import { requireAuth, requirePermission } from "../middleware/auth.js";
import { setSessionCookies } from "../utils/session.js";
import { DESKTOP_BANNER_VI, desktopOAuthRedirectUri, desktopSetupState, isDesktopMode, } from "./desktopConfig.js";
import { clearAdminReset, requestAdminReset, verifyAdminResetCode, } from "./desktopAdminReset.js";
import { ensureDesktopDatabase, getDesktopPaths, getLastDatabaseError, recordDatabaseError } from "./desktopBootstrap.js";
import { applyDesktopSettingsToEnv, loadDesktopSettings, maskedDesktopSettings, saveDesktopSettings, } from "./desktopSettings.js";
import { countOverdueJobs } from "./desktopScheduler.js";
import { RESTART_EXIT_CODE, applyUpdate, currentAppVersion, depsFingerprintOf, evaluateManifest, fetchManifest, lastFailedUpdateVersion, previousOverrideVersion, rollbackUpdate, } from "./desktopUpdate.js";
export const desktopRouter = Router();
function desktopOnly(_req, res, next) {
    if (!isDesktopMode()) {
        res.status(404).json({ error: "Không tìm thấy tài nguyên" });
        return;
    }
    next();
}
async function userCount() {
    const db = await getPrisma();
    return db.user.count({ where: { deletedAt: null } });
}
/** Quản trị viên đầu tiên (SUPER_ADMIN sớm nhất, không có thì người dùng
 *  đầu tiên). Bản Windows một máy/một tổ chức nên đây là tài khoản chủ máy. */
async function firstAdmin() {
    const db = await getPrisma();
    const member = await db.organizationMember.findFirst({
        where: { role: "SUPER_ADMIN", deletedAt: null, user: { deletedAt: null } },
        orderBy: { createdAt: "asc" },
        include: { user: true },
    }).catch(() => null);
    if (member) {
        return { userId: member.userId, email: member.user.email, organizationId: member.organizationId };
    }
    const user = await db.user.findFirst({
        where: { deletedAt: null }, orderBy: { createdAt: "asc" },
    }).catch(() => null);
    return user ? { userId: user.id, email: user.email, organizationId: null } : null;
}
desktopRouter.get("/status", desktopOnly, async (_req, res) => {
    const base = {
        desktop: true,
        bannerVi: DESKTOP_BANNER_VI,
        oauthRedirectUri: desktopOAuthRedirectUri(),
        appDataDir: getDesktopPaths()?.appDataDir ?? null,
        version: currentAppVersion(),
    };
    let count = null;
    let liveError = null;
    try {
        count = await userCount();
    }
    catch (err) {
        // Tự phục hồi: thử tạo bảng ngay tại đây (init.sql/SQL nhúng) rồi đếm lại,
        // để nút Thử lại thật sự sửa được thay vì chỉ báo lỗi lặp lại.
        try {
            await ensureDesktopDatabase(await getPrisma(), (process.env.DESKTOP_INIT_SQL ?? "").trim(), (process.env.DESKTOP_MIGRATIONS_DIR ?? "").trim());
            count = await userCount();
        }
        catch (healErr) {
            count = null;
            liveError = recordDatabaseError(healErr, getDesktopPaths()?.logFile);
            void err;
        }
    }
    const state = desktopSetupState(count);
    if (!state.databaseReady) {
        // Không đọc được DB: báo lỗi rõ ràng (503) để frontend hiện màn hình
        // lỗi + thử lại + cập nhật, không âm thầm rơi về đăng nhập.
        res.status(503).json({
            ...base, ...state, overdueJobs: 0, adminEmail: null,
            errorDetail: getLastDatabaseError() ?? liveError,
            error: "Chưa mở được cơ sở dữ liệu trên máy. Hãy thoát hẳn app (chuột phải biểu tượng khay hệ thống > Thoát hẳn) rồi mở lại. Nếu vẫn lỗi, kiểm tra bản cập nhật ở dưới hoặc cài lại app — dữ liệu trong thư mục app-data không bị xoá khi cài đè.",
        });
        return;
    }
    let overdueJobs = 0;
    let adminEmail = null;
    if (!state.setupRequired) {
        overdueJobs = await countOverdueJobs(await getPrisma()).catch(() => 0);
        adminEmail = (await firstAdmin().catch(() => null))?.email ?? null;
    }
    res.json({ ...base, ...state, overdueJobs, adminEmail });
});
// --- Quên mật khẩu / đặt lại tài khoản quản trị (chỉ bản Windows) ---
// Mã 6 số ghi vào tệp trong thư mục dữ liệu trên chính máy này: ai ngồi
// trước máy, mở được thư mục dữ liệu mới đặt lại được. Không gửi mã qua
// mạng. Giới hạn tần suất + mã hết hạn 15 phút + tối đa 5 lần thử sai.
const adminResetLimiter = rateLimit({
    windowMs: 15 * 60 * 1000, limit: 10,
    standardHeaders: true, legacyHeaders: false,
    message: { error: "Thử đặt lại mật khẩu quá nhiều lần. Hãy đợi 15 phút rồi thử lại." },
});
desktopRouter.post("/admin-reset/request", desktopOnly, adminResetLimiter, async (_req, res) => {
    const paths = getDesktopPaths();
    if (!paths) {
        res.status(503).json({ error: "Bản Windows chưa khởi tạo xong thư mục dữ liệu" });
        return;
    }
    let count = null;
    let liveError = null;
    try {
        count = await userCount();
    }
    catch (err) {
        // Tự phục hồi: thử tạo bảng ngay tại đây (init.sql/SQL nhúng) rồi đếm lại,
        // để nút Thử lại thật sự sửa được thay vì chỉ báo lỗi lặp lại.
        try {
            await ensureDesktopDatabase(await getPrisma(), (process.env.DESKTOP_INIT_SQL ?? "").trim(), (process.env.DESKTOP_MIGRATIONS_DIR ?? "").trim());
            count = await userCount();
        }
        catch (healErr) {
            count = null;
            liveError = recordDatabaseError(healErr, getDesktopPaths()?.logFile);
            void err;
        }
    }
    const state = desktopSetupState(count);
    if (!state.databaseReady) {
        res.status(503).json({ error: "Chưa mở được cơ sở dữ liệu trên máy. Hãy thoát hẳn app rồi mở lại." });
        return;
    }
    if (state.setupRequired) {
        res.status(409).json({
            setupRequired: true,
            error: "App chưa được thiết lập tài khoản quản trị. Hãy tạo tài khoản ở màn hình thiết lập lần đầu.",
        });
        return;
    }
    const admin = await firstAdmin().catch(() => null);
    const { codeFile, expiresAt } = requestAdminReset(paths.appDataDir);
    res.json({
        codeFile, expiresAt, adminEmail: admin?.email ?? null,
        message: "Đã ghi mã 6 số vào tệp trên máy này. Mở tệp, nhập mã cùng mật khẩu mới vào app. Mã hết hạn sau 15 phút.",
    });
});
const adminResetConfirmSchema = z.object({
    code: z.string().regex(/^\d{6}$/, "Mã gồm đúng 6 chữ số"),
    newPassword: z.string().min(10, "Mật khẩu phải dài ít nhất 10 ký tự").max(128)
        .regex(/[A-Za-z]/, "Mật khẩu cần có chữ").regex(/[0-9]/, "Mật khẩu cần có số"),
});
desktopRouter.post("/admin-reset/confirm", desktopOnly, adminResetLimiter, async (req, res) => {
    const paths = getDesktopPaths();
    if (!paths) {
        res.status(503).json({ error: "Bản Windows chưa khởi tạo xong thư mục dữ liệu" });
        return;
    }
    const parsed = adminResetConfirmSchema.safeParse(req.body);
    if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message ?? "Dữ liệu không hợp lệ" });
        return;
    }
    const verified = verifyAdminResetCode(paths.appDataDir, parsed.data.code);
    if (!verified.ok) {
        const messages = {
            no_code: "Chưa có mã đặt lại nào đang hiệu lực. Hãy bấm lấy mã trước.",
            expired: "Mã đã hết hạn (15 phút). Hãy lấy mã mới.",
            wrong_code: "Mã không đúng" + (verified.attemptsLeft !== undefined
                ? ", còn " + verified.attemptsLeft + " lần thử." : "."),
            too_many_attempts: "Nhập sai mã quá nhiều lần, mã đã bị huỷ. Hãy lấy mã mới.",
        };
        res.status(400).json({ error: messages[verified.reason] });
        return;
    }
    const admin = await firstAdmin().catch(() => null);
    if (!admin) {
        clearAdminReset(paths.appDataDir);
        res.status(409).json({
            setupRequired: true,
            error: "App chưa có tài khoản quản trị. Hãy tạo tài khoản ở màn hình thiết lập lần đầu.",
        });
        return;
    }
    const passwordHash = await hashPassword(parsed.data.newPassword);
    const db = await getPrisma();
    await db.user.update({
        where: { id: admin.userId },
        data: { passwordHash, isActive: true, deletedAt: null },
    });
    clearAdminReset(paths.appDataDir);
    await db.auditLog.create({
        data: {
            organizationId: admin.organizationId, userId: admin.userId,
            action: "desktop.admin_reset", status: "SUCCESS",
            details: { method: "local_code_file" },
        },
    }).catch(() => undefined);
    res.json({
        adminEmail: admin.email,
        message: "Đã đặt lại mật khẩu cho tài khoản " + admin.email + ". Đăng nhập bằng mật khẩu mới nhé.",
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
    const result = await db.$transaction(async (tx) => {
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
    const token = jwt.sign({ userId: result.user.id, organizationId: result.org.id, role: "SUPER_ADMIN", email }, env.jwtSecret, { expiresIn: env.jwtExpiresIn, algorithm: "HS256" });
    const csrfToken = setSessionCookies(req, res, token);
    res.status(201).json({
        csrfToken,
        user: { id: result.user.id, email, fullName, role: "SUPER_ADMIN", organizationId: result.org.id },
        message: "Thiết lập xong. Tiếp theo: vào Cài đặt hệ thống nhập Meta App ID/Secret để kết nối Fanpage.",
    });
});
function settingsKey() {
    return Buffer.from(process.env.TOKEN_ENCRYPTION_KEY ?? "", "base64");
}
desktopRouter.get("/settings", desktopOnly, requireAuth, requirePermission("settings:manage"), (_req, res) => {
    const paths = getDesktopPaths();
    if (!paths) {
        res.status(503).json({ error: "Bản Windows chưa khởi tạo xong thư mục dữ liệu" });
        return;
    }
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
    if (!paths) {
        res.status(503).json({ error: "Bản Windows chưa khởi tạo xong thư mục dữ liệu" });
        return;
    }
    const parsed = settingsSchema.safeParse(req.body);
    if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message ?? "Dữ liệu không hợp lệ" });
        return;
    }
    const key = settingsKey();
    const current = loadDesktopSettings(paths.settingsFile, key);
    const next = { ...current };
    const d = parsed.data;
    if (d.metaAppId !== undefined)
        next.metaAppId = d.metaAppId.trim() || undefined;
    if (d.metaGraphApiVersion !== undefined)
        next.metaGraphApiVersion = d.metaGraphApiVersion;
    if (d.includeReadInsights !== undefined)
        next.includeReadInsights = d.includeReadInsights;
    if (d.aiModel !== undefined)
        next.aiModel = d.aiModel.trim() || undefined;
    if (d.aiBaseUrl !== undefined)
        next.aiBaseUrl = d.aiBaseUrl.trim() || undefined;
    for (const field of ["metaAppSecret", "aiApiKey"]) {
        const value = d[field]?.trim();
        if (value === "CLEAR")
            next[field] = undefined;
        else if (value)
            next[field] = value;
    }
    saveDesktopSettings(paths.settingsFile, key, next);
    applyDesktopSettingsToEnv(next);
    if (!next.metaAppSecret)
        delete process.env.META_APP_SECRET;
    if (!next.aiApiKey)
        delete process.env.AI_API_KEY;
    const db = await getPrisma().catch(() => null);
    await db?.auditLog.create({
        data: { organizationId: req.auth.organizationId, userId: req.auth.userId,
            action: "desktop.settings.update", status: "SUCCESS" },
    }).catch(() => undefined);
    res.json({
        settings: maskedDesktopSettings(next),
        message: "Đã lưu cài đặt (mã hoá trên máy này). Secret không hiển thị lại.",
    });
});
// --- Cập nhật tự động trong app (kiểu P-Care Auto) ---
// Kiểm tra/áp dụng bản mới từ repo GitHub chính thức; vỏ app khởi động lại
// backend (mã thoát 42) để chạy code mới trong app-override. Dữ liệu/token
// giữ nguyên. Đổi vỏ/thư viện/schema thì báo cần bộ cài, không áp dụng tại chỗ.
function shellVersion() {
    const raw = (process.env.SHELL_VERSION ?? "").trim();
    return /^\d+\.\d+\.\d+$/.test(raw) ? raw : currentAppVersion();
}
function bundledBackendDir() {
    return (process.env.BUNDLED_BACKEND_DIR ?? "").trim();
}
async function checkForUpdate() {
    const paths = getDesktopPaths();
    if (!paths)
        throw new Error("Bản Windows chưa khởi tạo xong thư mục dữ liệu");
    const manifest = await fetchManifest();
    const result = evaluateManifest(manifest, {
        currentVersion: currentAppVersion(),
        shellVersion: shellVersion(),
        currentDepsFingerprint: bundledBackendDir() ? depsFingerprintOf(bundledBackendDir()) : "",
        failedVersion: lastFailedUpdateVersion(paths.appDataDir),
    });
    return { manifest, result, paths };
}
function scheduleRestart(res, body) {
    const supervised = (process.env.DESKTOP_SUPERVISED ?? "").trim().toLowerCase() === "true";
    res.json({ ...body, restarting: supervised });
    if (supervised) {
        // Vỏ Tauri thấy mã thoát 42 sẽ khởi động lại backend với code mới.
        setTimeout(() => process.exit(RESTART_EXIT_CODE), 600).unref?.();
    }
}
// Kiểm tra/áp dụng cập nhật KHÔNG cần đăng nhập: người bị khoá ngoài màn
// hình đăng nhập vẫn nhận được bản sửa lỗi. An toàn vì payload chỉ tải từ
// repo GitHub chính thức đã ghim cứng, kiểm SHA-256 từng tệp, backend chỉ
// nghe 127.0.0.1, và UI vẫn bắt bấm xác nhận. Quay lui (rollback) giữ yêu
// cầu đăng nhập quản trị; bản hỏng tự quay lui lúc khởi động đã có sẵn.
const updateApplyLimiter = rateLimit({
    windowMs: 15 * 60 * 1000, limit: 5,
    standardHeaders: true, legacyHeaders: false,
    message: { error: "Thử cập nhật quá nhiều lần. Hãy đợi 15 phút rồi thử lại." },
});
desktopRouter.get("/update/check", desktopOnly, async (_req, res) => {
    try {
        const { result, paths } = await checkForUpdate();
        res.json({ ...result, previousVersion: previousOverrideVersion(paths.appDataDir) });
    }
    catch (err) {
        res.status(502).json({
            error: "Chưa kiểm tra được bản cập nhật: " + (err instanceof Error ? err.message : "lỗi mạng"),
            currentVersion: currentAppVersion(),
        });
    }
});
desktopRouter.post("/update/apply", desktopOnly, updateApplyLimiter, async (_req, res) => {
    try {
        const { manifest, result, paths } = await checkForUpdate();
        if (!result.updateAvailable) {
            res.status(409).json({ error: "App đang ở bản mới nhất (" + result.currentVersion + ")", ...result });
            return;
        }
        if (result.requiresInstaller) {
            res.status(409).json({ error: result.requiresInstallerReason, ...result });
            return;
        }
        const applied = await applyUpdate({
            appDataDir: paths.appDataDir,
            manifest,
            bundledBackendDir: bundledBackendDir() || undefined,
            bundledFrontendDir: (process.env.BUNDLED_FRONTEND_DIST ?? "").trim() || undefined,
        });
        const db = await getPrisma().catch(() => null);
        await db?.auditLog.create({
            data: { organizationId: null, userId: null,
                action: "desktop.update.apply", status: "SUCCESS",
                details: { version: applied.version, downloadedFiles: applied.downloadedFiles } },
        }).catch(() => undefined);
        scheduleRestart(res, {
            message: "Đã cập nhật lên bản " + applied.version + ". App đang khởi động lại, dữ liệu và token giữ nguyên.",
            ...applied,
        });
    }
    catch (err) {
        res.status(502).json({ error: "Cập nhật chưa thành công, app vẫn chạy bản cũ: " +
                (err instanceof Error ? err.message : "lỗi không rõ") });
    }
});
desktopRouter.post("/update/rollback", desktopOnly, requireAuth, requirePermission("settings:manage"), async (req, res) => {
    const paths = getDesktopPaths();
    if (!paths) {
        res.status(503).json({ error: "Bản Windows chưa khởi tạo xong thư mục dữ liệu" });
        return;
    }
    try {
        const rolled = rollbackUpdate(paths.appDataDir);
        const db = await getPrisma().catch(() => null);
        await db?.auditLog.create({
            data: { organizationId: req.auth.organizationId, userId: req.auth.userId,
                action: "desktop.update.rollback", status: "SUCCESS", details: { version: rolled.version } },
        }).catch(() => undefined);
        scheduleRestart(res, {
            message: rolled.version
                ? "Đã quay lui về bản " + rolled.version + ". App đang khởi động lại."
                : "Đã quay lui về bản đóng gói trong bộ cài. App đang khởi động lại.",
            version: rolled.version,
        });
    }
    catch (err) {
        res.status(409).json({ error: err instanceof Error ? err.message : "Không quay lui được" });
    }
});
