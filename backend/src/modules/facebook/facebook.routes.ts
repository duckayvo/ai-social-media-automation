import { Router, type NextFunction, type Request, type Response } from "express";
import { databaseConfigured, getPrisma } from "../../config/prisma.js";
import { requireAuth, requirePermission } from "../../middleware/auth.js";
import { loadEncryptionKey } from "../../utils/encryption.js";
import { getMetaConfig, META_NOT_CONFIGURED_MESSAGE, type MetaConfig } from "./metaConfig.js";
import { MetaApiError } from "./metaErrors.js";
import { MetaClient } from "./metaClient.js";
import {
  consumeOAuthState, createOAuthState, disconnectPage, getConnectionSummary,
  listPages, refreshPage, saveFacebookConnection,
} from "./facebook.service.js";
import { verifySignedRequest, deletionConfirmationCode, deleteFacebookUserData } from "./dataDeletion.js";

// Phase 2 — Meta integration. Honest states only: without a configured Meta
// App the OAuth/status/refresh endpoints return 503 "Chưa cấu hình Meta App";
// listing/disconnecting already-stored Pages works without Meta config so a
// user can always remove a stored token. Tokens never appear in responses.
export const facebookRouter = Router();

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request { metaConfig?: MetaConfig }
  }
}

function requireMetaConfig(req: Request, res: Response, next: NextFunction): void {
  const config = getMetaConfig();
  if (!config) {
    res.status(503).json({ error: META_NOT_CONFIGURED_MESSAGE, code: "META_NOT_CONFIGURED" });
    return;
  }
  req.metaConfig = config;
  next();
}

function requireDatabase(_req: Request, res: Response, next: NextFunction): void {
  if (!databaseConfigured()) {
    res.status(503).json({ error: "Máy chủ chưa cấu hình cơ sở dữ liệu (DATABASE_URL). Xem DEPLOYMENT.md." });
    return;
  }
  next();
}

function encryptionKeyOr503(res: Response): Buffer | null {
  try {
    return loadEncryptionKey(process.env.TOKEN_ENCRYPTION_KEY);
  } catch {
    res.status(503).json({
      error: "Máy chủ chưa cấu hình TOKEN_ENCRYPTION_KEY (32 byte base64) để mã hoá token Fanpage. Xem DEPLOYMENT.md.",
    });
    return null;
  }
}

function frontendRedirect(config: MetaConfig, params: Record<string, string>): string {
  const url = new URL(config.frontendUrl + "/");
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  return url.toString();
}

// Step 1: authenticated user with facebook:manage starts OAuth.
facebookRouter.get(
  "/oauth/start",
  requireAuth, requirePermission("facebook:manage"), requireMetaConfig, requireDatabase,
  async (req, res) => {
    const config = req.metaConfig as MetaConfig;
    const prisma = await getPrisma();
    const state = await createOAuthState(prisma, {
      userId: req.auth!.userId,
      organizationId: req.auth!.organizationId,
    });
    await prisma.auditLog.create({
      data: {
        organizationId: req.auth!.organizationId, userId: req.auth!.userId,
        action: "facebook.oauth_start", status: "SUCCESS",
      },
    });
    res.json({ url: new MetaClient(config).buildOAuthUrl(state), expiresInSeconds: 600 });
  },
);

// Step 2: Meta redirects the browser here. No JWT (browser redirect) — the
// single-use state binds this callback to the user+organization that started it.
facebookRouter.get("/oauth/callback", requireMetaConfig, requireDatabase, async (req, res) => {
  const config = req.metaConfig as MetaConfig;
  const fail = (messageVi: string) =>
    res.redirect(frontendRedirect(config, { facebook: "error", message: messageVi }));
  if (typeof req.query.error === "string") {
    fail("Bạn đã hủy hoặc từ chối cấp quyền trên Facebook. Fanpage chưa được kết nối.");
    return;
  }
  const code = typeof req.query.code === "string" ? req.query.code : "";
  const state = typeof req.query.state === "string" ? req.query.state : "";
  if (!code || !state) {
    fail("Phản hồi từ Facebook thiếu mã xác thực. Vui lòng bấm kết nối lại.");
    return;
  }
  const key = encryptionKeyOr503(res);
  if (!key) return;
  const prisma = await getPrisma();
  let bound: { userId: string; organizationId: string };
  try {
    bound = await consumeOAuthState(prisma, state);
  } catch (err) {
    fail(err instanceof Error ? err.message : "Phiên xác thực Facebook không hợp lệ.");
    return;
  }
  try {
    const client = new MetaClient(config);
    const shortLived = await client.exchangeCodeForToken(code);
    // Long-lived user token => Page tokens derived from it do not expire on
    // the short-lived schedule. If Meta refuses the exchange, fail honestly
    // instead of silently storing a soon-to-expire token.
    const longLived = await client.exchangeLongLivedToken(shortLived.accessToken);
    const [fbUser, grantedPermissions, pages] = await Promise.all([
      client.getMe(longLived.accessToken),
      client.getGrantedPermissions(longLived.accessToken),
      client.getPages(longLived.accessToken),
    ]);
    const result = await saveFacebookConnection(prisma, {
      organizationId: bound.organizationId,
      userId: bound.userId,
      fbUser,
      userToken: longLived.accessToken,
      userTokenExpiresAt: longLived.expiresInSeconds
        ? new Date(Date.now() + longLived.expiresInSeconds * 1000)
        : null,
      grantedPermissions,
      pages,
      encryptionKey: key,
    });
    res.redirect(frontendRedirect(config, {
      facebook: "connected",
      pages: String(result.pageCount),
      publishCapable: String(result.publishCapableCount),
    }));
  } catch (err) {
    const messageVi = err instanceof MetaApiError
      ? err.messageVi
      : "Kết nối Fanpage thất bại. Vui lòng thử lại.";
    await prisma.auditLog.create({
      data: {
        organizationId: bound.organizationId, userId: bound.userId,
        action: "facebook.connect", status: "FAILED",
        details: err instanceof MetaApiError
          ? { metaErrorCode: err.code, metaErrorSubcode: err.subcode }
          : { reason: "unknown" },
      },
    }).catch(() => undefined);
    fail(messageVi);
  }
});

facebookRouter.get("/status", requireAuth, requireMetaConfig, requireDatabase, async (req, res) => {
  const prisma = await getPrisma();
  const summary = await getConnectionSummary(prisma, req.auth!.organizationId);
  res.json({ metaConfigured: true, ...summary });
});

facebookRouter.get("/pages", requireAuth, requireDatabase, async (req, res) => {
  const prisma = await getPrisma();
  const pages = await listPages(prisma, req.auth!.organizationId);
  res.json({ metaConfigured: getMetaConfig() !== null, pages });
});

facebookRouter.post(
  "/pages/:id/refresh",
  requireAuth, requirePermission("facebook:manage"), requireMetaConfig, requireDatabase,
  async (req, res) => {
    const key = encryptionKeyOr503(res);
    if (!key) return;
    const prisma = await getPrisma();
    const result = await refreshPage(prisma, new MetaClient(req.metaConfig as MetaConfig), {
      organizationId: req.auth!.organizationId,
      userId: req.auth!.userId,
      pageRowId: req.params.id,
      encryptionKey: key,
    });
    if (!result) {
      res.status(404).json({ error: "Không tìm thấy Fanpage trong tổ chức của bạn" });
      return;
    }
    res.json(result);
  },
);

facebookRouter.post(
  "/pages/:id/disconnect",
  requireAuth, requirePermission("facebook:manage"), requireDatabase,
  async (req, res) => {
    const prisma = await getPrisma();
    const page = await disconnectPage(prisma, {
      organizationId: req.auth!.organizationId,
      userId: req.auth!.userId,
      pageRowId: req.params.id,
    });
    if (!page) {
      res.status(404).json({ error: "Không tìm thấy Fanpage trong tổ chức của bạn" });
      return;
    }
    res.json({ page, message: "Đã ngắt kết nối và xoá token đã mã hoá của Fanpage." });
  },
);

// Phase 8 — Meta Data Deletion Request callback (công khai, xác thực bằng
// chữ ký signed_request của Meta, không dùng phiên đăng nhập).
// Đăng ký trong Meta App: Settings > Basic > Data Deletion Request URL =
// https://ten-mien-cua-ban/api/facebook/data-deletion
facebookRouter.post("/data-deletion", requireMetaConfig, requireDatabase, async (req, res) => {
  const signedRequest = typeof req.body?.signed_request === "string" ? req.body.signed_request : "";
  const payload = verifySignedRequest(signedRequest, req.metaConfig!.appSecret);
  if (!payload?.user_id) {
    res.status(400).json({ error: "signed_request không hợp lệ" }); return;
  }
  const prisma = await getPrisma();
  await deleteFacebookUserData(prisma, payload.user_id);
  const code = deletionConfirmationCode(payload.user_id, req.metaConfig!.appSecret);
  res.json({
    url: req.metaConfig!.frontendUrl + "/data-deletion?code=" + code,
    confirmation_code: code,
  });
});
