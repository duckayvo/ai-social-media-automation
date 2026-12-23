import { decryptToken, encryptToken } from "../../utils/encryption.js";
import { createNotification } from "../../utils/notify.js";
import { MetaApiError } from "./metaErrors.js";
import type { DiscoveredPage, FacebookUserInfo, MetaClient } from "./metaClient.js";
import {
  generateOAuthState, hashOAuthState, validateOAuthStateRecord, OAUTH_STATE_TTL_MS,
} from "./oauthState.js";
import { derivePageStatus, isPublishCapable, pageStatusLabel } from "./pageStatus.js";

// Storage/service layer. `prisma` is the lazy Prisma client (typed loosely, as
// in Phase 1, because the client is generated at deploy time). Tokens are
// encrypted before they touch the DB and are never returned in DTOs or audit
// details.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = any;

export interface PageDto {
  id: string;
  pageId: string;
  name: string;
  pictureUrl: string | null;
  category: string | null;
  status: string;
  statusLabel: string;
  publishCapable: boolean;
  tasks: string[];
  permissions: string[];
  hasToken: boolean;
  tokenExpiresAt: string | null;
  lastCheckedAt: string | null;
  facebookAccountName: string | null;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function pageToDto(row: any): PageDto {
  return {
    id: row.id,
    pageId: row.pageId,
    name: row.name,
    pictureUrl: row.pictureUrl ?? null,
    category: row.category ?? null,
    status: row.status,
    statusLabel: pageStatusLabel(row.status),
    publishCapable: row.publishCapable === true,
    tasks: Array.isArray(row.tasks) ? row.tasks : [],
    permissions: Array.isArray(row.permissions) ? row.permissions : [],
    hasToken: Boolean(row.token),
    tokenExpiresAt: row.token?.expiresAt ? new Date(row.token.expiresAt).toISOString() : null,
    lastCheckedAt: row.lastCheckedAt ? new Date(row.lastCheckedAt).toISOString() : null,
    facebookAccountName: row.facebookAccount?.displayName ?? null,
  };
}

async function audit(db: Db, entry: {
  organizationId: string; userId?: string; facebookPageId?: string;
  action: string; status: string; details?: Record<string, unknown>;
}): Promise<void> {
  await db.auditLog.create({
    data: {
      organizationId: entry.organizationId,
      userId: entry.userId ?? null,
      facebookPageId: entry.facebookPageId ?? null,
      action: entry.action,
      status: entry.status,
      details: entry.details ?? null, // never contains tokens/secrets
    },
  });
}

export async function createOAuthState(db: Db, input: { userId: string; organizationId: string }): Promise<string> {
  const state = generateOAuthState();
  await db.oAuthState.deleteMany({ where: { userId: input.userId, expiresAt: { lt: new Date() } } });
  await db.oAuthState.create({
    data: {
      stateHash: hashOAuthState(state),
      userId: input.userId,
      organizationId: input.organizationId,
      expiresAt: new Date(Date.now() + OAUTH_STATE_TTL_MS),
    },
  });
  return state;
}

export async function consumeOAuthState(
  db: Db,
  presentedState: string | null | undefined,
): Promise<{ userId: string; organizationId: string }> {
  if (!presentedState) throw new Error("Thiếu tham số state trong phản hồi từ Facebook.");
  const record = await db.oAuthState.findUnique({ where: { stateHash: hashOAuthState(presentedState) } });
  const validation = validateOAuthStateRecord(record, presentedState);
  if (!validation.ok) throw new Error(validation.reasonVi);
  // Single-use: only the first consumer wins.
  const updated = await db.oAuthState.updateMany({
    where: { id: record.id, consumedAt: null },
    data: { consumedAt: new Date() },
  });
  if (updated.count !== 1) {
    throw new Error("Phiên xác thực Facebook đã được sử dụng. Vui lòng bấm kết nối lại.");
  }
  return { userId: record.userId, organizationId: record.organizationId };
}

export async function saveFacebookConnection(db: Db, input: {
  organizationId: string;
  userId: string;
  fbUser: FacebookUserInfo;
  userToken: string;
  userTokenExpiresAt: Date | null;
  grantedPermissions: string[];
  pages: DiscoveredPage[];
  encryptionKey: Buffer;
}): Promise<{ pageCount: number; publishCapableCount: number }> {
  const now = new Date();
  let publishCapableCount = 0;
  await db.$transaction(async (tx: Db) => {
    const account = await tx.facebookAccount.upsert({
      where: { organizationId_facebookUserId: { organizationId: input.organizationId, facebookUserId: input.fbUser.id } },
      create: {
        organizationId: input.organizationId,
        facebookUserId: input.fbUser.id,
        displayName: input.fbUser.name,
        encryptedUserToken: encryptToken(input.userToken, input.encryptionKey),
        tokenExpiresAt: input.userTokenExpiresAt,
        status: "CONNECTED",
      },
      update: {
        displayName: input.fbUser.name,
        encryptedUserToken: encryptToken(input.userToken, input.encryptionKey),
        tokenExpiresAt: input.userTokenExpiresAt,
        status: "CONNECTED",
        deletedAt: null,
      },
    });
    for (const page of input.pages) {
      const publishCapable = isPublishCapable(page.tasks, input.grantedPermissions);
      if (publishCapable) publishCapableCount += 1;
      const status = derivePageStatus({ hasToken: true, tasks: page.tasks, grantedPermissions: input.grantedPermissions });
      const row = await tx.facebookPage.upsert({
        where: { organizationId_pageId: { organizationId: input.organizationId, pageId: page.pageId } },
        create: {
          organizationId: input.organizationId,
          facebookAccountId: account.id,
          pageId: page.pageId,
          name: page.name,
          pictureUrl: page.pictureUrl,
          category: page.category,
          permissions: input.grantedPermissions,
          tasks: page.tasks,
          publishCapable,
          status,
          lastCheckedAt: now,
        },
        update: {
          facebookAccountId: account.id,
          name: page.name,
          pictureUrl: page.pictureUrl,
          category: page.category,
          permissions: input.grantedPermissions,
          tasks: page.tasks,
          publishCapable,
          status,
          lastCheckedAt: now,
          deletedAt: null,
        },
      });
      const ciphertext = encryptToken(page.accessToken, input.encryptionKey);
      await tx.encryptedPageToken.upsert({
        where: { facebookPageId: row.id },
        create: { facebookPageId: row.id, ciphertext, keyVersion: 1, revokedAt: null },
        update: { ciphertext, keyVersion: 1, revokedAt: null },
      });
    }
    await audit(tx, {
      organizationId: input.organizationId,
      userId: input.userId,
      action: "facebook.connect",
      status: "SUCCESS",
      details: {
        facebookUserId: input.fbUser.id,
        pageCount: input.pages.length,
        publishCapableCount,
        grantedPermissions: input.grantedPermissions,
      },
    });
  });
  return { pageCount: input.pages.length, publishCapableCount };
}

export async function listPages(db: Db, organizationId: string): Promise<PageDto[]> {
  const rows = await db.facebookPage.findMany({
    where: { organizationId, deletedAt: null },
    include: {
      token: { select: { id: true, expiresAt: true } }, // ciphertext never selected for API use
      facebookAccount: { select: { displayName: true, facebookUserId: true } },
    },
    orderBy: { name: "asc" },
  });
  return rows.map(pageToDto);
}

export async function getConnectionSummary(db: Db, organizationId: string) {
  const [pages, accounts] = await Promise.all([
    db.facebookPage.findMany({
      where: { organizationId, deletedAt: null },
      select: { status: true, publishCapable: true },
    }),
    db.facebookAccount.findMany({
      where: { organizationId, deletedAt: null },
      select: { facebookUserId: true, displayName: true, status: true, tokenExpiresAt: true, updatedAt: true },
    }),
  ]);
  const byStatus: Record<string, number> = {};
  for (const p of pages) byStatus[p.status] = (byStatus[p.status] ?? 0) + 1;
  return {
    totalPages: pages.length,
    publishCapablePages: pages.filter((p: { publishCapable: boolean }) => p.publishCapable).length,
    byStatus,
    accounts: accounts.map((a: Record<string, unknown>) => ({
      facebookUserId: a.facebookUserId,
      displayName: a.displayName,
      status: a.status,
      statusLabel: pageStatusLabel(a.status as string),
      tokenExpiresAt: a.tokenExpiresAt ? new Date(a.tokenExpiresAt as string).toISOString() : null,
    })),
  };
}

async function findOrgPage(db: Db, organizationId: string, id: string) {
  return db.facebookPage.findFirst({
    where: { id, organizationId, deletedAt: null },
    include: { token: true, facebookAccount: true },
  });
}

export async function disconnectPage(db: Db, input: {
  organizationId: string; userId: string; pageRowId: string;
}): Promise<PageDto | null> {
  const row = await findOrgPage(db, input.organizationId, input.pageRowId);
  if (!row) return null;
  await db.encryptedPageToken.deleteMany({ where: { facebookPageId: row.id } });
  const updated = await db.facebookPage.update({
    where: { id: row.id },
    data: { status: "NOT_CONNECTED", publishCapable: false, lastCheckedAt: new Date() },
    include: { facebookAccount: { select: { displayName: true } } },
  });
  await audit(db, {
    organizationId: input.organizationId, userId: input.userId, facebookPageId: row.id,
    action: "facebook.disconnect", status: "SUCCESS",
    details: { pageId: row.pageId, name: row.name },
  });
  return pageToDto({ ...updated, token: null });
}

/** Re-checks a Page against Meta: refreshes info/tasks/token via the stored
 *  user token when available, otherwise validates the Page token via
 *  debug_token. Updates the stored status honestly on Meta errors. */
export async function refreshPage(db: Db, client: MetaClient, input: {
  organizationId: string; userId: string; pageRowId: string; encryptionKey: Buffer;
}): Promise<{ page: PageDto; warningVi: string | null } | null> {
  const row = await findOrgPage(db, input.organizationId, input.pageRowId);
  if (!row) return null;
  const now = new Date();
  try {
    if (!row.token) {
      const updated = await db.facebookPage.update({
        where: { id: row.id },
        data: { status: "NOT_CONNECTED", publishCapable: false, lastCheckedAt: now },
        include: { facebookAccount: { select: { displayName: true } } },
      });
      return { page: pageToDto({ ...updated, token: null }), warningVi: "Fanpage chưa có token. Vui lòng kết nối lại." };
    }
    const userTokenCipher = row.facebookAccount?.encryptedUserToken as string | undefined;
    if (userTokenCipher) {
      const userToken = decryptToken(userTokenCipher, input.encryptionKey);
      const [discovered, grantedPermissions] = await Promise.all([
        client.getPages(userToken),
        client.getGrantedPermissions(userToken),
      ]);
      const fresh = discovered.find((p) => p.pageId === row.pageId);
      if (!fresh) {
        const updated = await db.facebookPage.update({
          where: { id: row.id },
          data: { status: "MISSING_PERMISSION", publishCapable: false, lastCheckedAt: now },
          include: { token: { select: { id: true, expiresAt: true } }, facebookAccount: { select: { displayName: true } } },
        });
        await audit(db, {
          organizationId: input.organizationId, userId: input.userId, facebookPageId: row.id,
          action: "facebook.refresh", status: "FAILED",
          details: { pageId: row.pageId, reason: "page_not_in_me_accounts" },
        });
        await createNotification(db, input.organizationId, "PERMISSION_LOST",
          "Fanpage mất quyền truy cập",
          "Tài khoản Facebook không còn quyền quản lý Fanpage \"" + row.name + "\". Hãy kết nối lại bằng tài khoản có vai trò trên Fanpage.");
        return {
          page: pageToDto(updated),
          warningVi: "Tài khoản Facebook không còn quyền quản lý Fanpage này. Vui lòng kết nối lại bằng tài khoản có vai trò trên Fanpage.",
        };
      }
      const publishCapable = isPublishCapable(fresh.tasks, grantedPermissions);
      const status = derivePageStatus({ hasToken: true, tasks: fresh.tasks, grantedPermissions });
      await db.encryptedPageToken.update({
        where: { facebookPageId: row.id },
        data: { ciphertext: encryptToken(fresh.accessToken, input.encryptionKey), revokedAt: null },
      });
      const updated = await db.facebookPage.update({
        where: { id: row.id },
        data: {
          name: fresh.name, pictureUrl: fresh.pictureUrl, category: fresh.category,
          tasks: fresh.tasks, permissions: grantedPermissions, publishCapable, status, lastCheckedAt: now,
        },
        include: { token: { select: { id: true, expiresAt: true } }, facebookAccount: { select: { displayName: true } } },
      });
      await audit(db, {
        organizationId: input.organizationId, userId: input.userId, facebookPageId: row.id,
        action: "facebook.refresh", status: "SUCCESS",
        details: { pageId: row.pageId, status, publishCapable },
      });
      return { page: pageToDto(updated), warningVi: null };
    }
    // No stored user token: validate the Page token itself.
    const pageToken = decryptToken(row.token.ciphertext, input.encryptionKey);
    const debug = await client.debugToken(pageToken);
    if (!debug.isValid) {
      const updated = await db.facebookPage.update({
        where: { id: row.id },
        data: { status: "TOKEN_EXPIRED", publishCapable: false, lastCheckedAt: now },
        include: { token: { select: { id: true, expiresAt: true } }, facebookAccount: { select: { displayName: true } } },
      });
      await createNotification(db, input.organizationId, "TOKEN_EXPIRED",
        "Token Fanpage đã hết hạn",
        "Fanpage \"" + row.name + "\" cần kết nối lại trước khi đăng bài hoặc đồng bộ số liệu.");
      return { page: pageToDto(updated), warningVi: "Token Fanpage không còn hiệu lực. Vui lòng kết nối lại." };
    }
    const info = await client.getPageInfo(row.pageId, pageToken);
    await db.encryptedPageToken.update({
      where: { facebookPageId: row.id },
      data: { expiresAt: debug.expiresAt },
    });
    const updated = await db.facebookPage.update({
      where: { id: row.id },
      data: {
        name: info.name ?? row.name, pictureUrl: info.pictureUrl ?? row.pictureUrl,
        category: info.category ?? row.category, permissions: debug.scopes, lastCheckedAt: now,
      },
      include: { token: { select: { id: true, expiresAt: true } }, facebookAccount: { select: { displayName: true } } },
    });
    await audit(db, {
      organizationId: input.organizationId, userId: input.userId, facebookPageId: row.id,
      action: "facebook.refresh", status: "SUCCESS",
      details: { pageId: row.pageId, via: "debug_token" },
    });
    return { page: pageToDto(updated), warningVi: null };
  } catch (err) {
    if (err instanceof MetaApiError) {
      const updated = await db.facebookPage.update({
        where: { id: row.id },
        data: {
          status: err.status,
          publishCapable: err.status === "CONNECTED" ? row.publishCapable : false,
          lastCheckedAt: now,
        },
        include: { token: { select: { id: true, expiresAt: true } }, facebookAccount: { select: { displayName: true } } },
      });
      await audit(db, {
        organizationId: input.organizationId, userId: input.userId, facebookPageId: row.id,
        action: "facebook.refresh", status: "FAILED",
        details: { pageId: row.pageId, metaErrorCode: err.code, metaErrorSubcode: err.subcode },
      });
      return { page: pageToDto(updated), warningVi: err.messageVi };
    }
    throw err;
  }
}
