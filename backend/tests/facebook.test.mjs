// Phase 2 tests. MOCK Meta responses live ONLY in this file (labelled MOCK);
// production code paths call the real Graph API and never fabricate results.
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { getMetaConfig, FACEBOOK_SCOPES, OAUTH_CALLBACK_PATH } from "../src/modules/facebook/metaConfig.ts";
import { MetaClient, parsePagesResponse, parseGrantedPermissions } from "../src/modules/facebook/metaClient.ts";
import { mapMetaErrorCode, MetaApiError } from "../src/modules/facebook/metaErrors.ts";
import {
  generateOAuthState, hashOAuthState, validateOAuthStateRecord, OAUTH_STATE_TTL_MS,
} from "../src/modules/facebook/oauthState.ts";
import { derivePageStatus, isPublishCapable, pageStatusLabel } from "../src/modules/facebook/pageStatus.ts";
import {
  saveFacebookConnection, disconnectPage, pageToDto, consumeOAuthState, createOAuthState,
} from "../src/modules/facebook/facebook.service.ts";
import { decryptToken } from "../src/utils/encryption.ts";
import { hasPermission } from "../src/utils/rbac.ts";

const MOCK_CONFIG = {
  appId: "1234567890",
  appSecret: "MOCK_APP_SECRET",
  graphApiVersion: "v21.0",
  redirectUri: "http://localhost:4000" + OAUTH_CALLBACK_PATH,
  frontendUrl: "http://localhost:5173",
};
function mockFetch(handler) {
  const calls = [];
  const fn = async (url, init) => {
    calls.push({ url: String(url), init });
    const body = handler(String(url), init);
    return { ok: !body.error, status: body.error ? 400 : 200, json: async () => body };
  };
  fn.calls = calls;
  return fn;
}

// ---------- config ----------
test("chưa có META_APP_ID/SECRET thì config null (endpoint trả 503 trung thực)", () => {
  assert.equal(getMetaConfig({}), null);
  assert.equal(getMetaConfig({ META_APP_ID: "1" }), null);
  assert.equal(getMetaConfig({ META_APP_SECRET: "x" }), null);
});
test("có đủ App ID/Secret thì config đọc đúng redirect URI mặc định", () => {
  const cfg = getMetaConfig({ META_APP_ID: "1", META_APP_SECRET: "s" });
  assert.equal(cfg.redirectUri, "http://localhost:4000/api/facebook/oauth/callback");
  assert.equal(cfg.graphApiVersion, "v21.0");
  const cfg2 = getMetaConfig({ META_APP_ID: "1", META_APP_SECRET: "s", META_REDIRECT_URI: "https://example.com/api/facebook/oauth/callback" });
  assert.equal(cfg2.redirectUri, "https://example.com/api/facebook/oauth/callback");
});

// ---------- OAuth URL + state ----------
test("OAuth URL chứa đúng scope tối thiểu, state và redirect_uri", () => {
  const url = new URL(new MetaClient(MOCK_CONFIG).buildOAuthUrl("STATE_XYZ"));
  assert.equal(url.hostname, "www.facebook.com");
  assert.equal(url.searchParams.get("client_id"), MOCK_CONFIG.appId);
  assert.equal(url.searchParams.get("redirect_uri"), MOCK_CONFIG.redirectUri);
  assert.equal(url.searchParams.get("state"), "STATE_XYZ");
  assert.deepEqual(url.searchParams.get("scope").split(","), [...FACEBOOK_SCOPES]);
  assert.deepEqual([...FACEBOOK_SCOPES], ["pages_show_list", "pages_read_engagement", "pages_manage_posts"]);
});
test("state ngẫu nhiên, lưu dạng hash, không trùng nhau", () => {
  const a = generateOAuthState(); const b = generateOAuthState();
  assert.notEqual(a, b);
  assert.match(hashOAuthState(a), /^[0-9a-f]{64}$/);
  assert.ok(!hashOAuthState(a).includes(a));
});
test("validate state: đúng thì qua, sai/hết hạn/đã dùng thì bị chặn", () => {
  const state = generateOAuthState();
  const record = {
    stateHash: hashOAuthState(state), userId: "u1", organizationId: "o1",
    expiresAt: new Date(Date.now() + OAUTH_STATE_TTL_MS), consumedAt: null,
  };
  assert.equal(validateOAuthStateRecord(record, state).ok, true);
  assert.equal(validateOAuthStateRecord(record, "sai-state").ok, false);
  assert.equal(validateOAuthStateRecord(record, "").ok, false);
  assert.equal(validateOAuthStateRecord(null, state).ok, false);
  assert.equal(validateOAuthStateRecord({ ...record, consumedAt: new Date() }, state).ok, false);
  assert.equal(validateOAuthStateRecord({ ...record, expiresAt: new Date(Date.now() - 1000) }, state).ok, false);
});
test("create/consume OAuth state qua DB giả: dùng một lần duy nhất", async () => {
  const rows = [];
  const db = { oAuthState: {
    deleteMany: async () => ({ count: 0 }),
    create: async ({ data }) => { rows.push({ id: "s1", consumedAt: null, ...data }); return rows[0]; },
    findUnique: async ({ where }) => rows.find((r) => r.stateHash === where.stateHash) ?? null,
    updateMany: async ({ where, data }) => {
      const row = rows.find((r) => r.id === where.id && r.consumedAt === null);
      if (!row) return { count: 0 };
      row.consumedAt = data.consumedAt; return { count: 1 };
    },
  } };
  const state = await createOAuthState(db, { userId: "u1", organizationId: "o1" });
  assert.ok(!JSON.stringify(rows).includes(state)); // DB chỉ chứa hash
  assert.deepEqual(await consumeOAuthState(db, state), { userId: "u1", organizationId: "o1" });
  await assert.rejects(() => consumeOAuthState(db, state)); // lần hai bị chặn
});

// ---------- Meta client với MOCK fetch ----------
test("MOCK: đổi code lấy token gửi đúng tham số phía máy chủ", async () => {
  const fetchFn = mockFetch(() => ({ access_token: "MOCK_SHORT_TOKEN", token_type: "bearer", expires_in: 3600 }));
  const client = new MetaClient(MOCK_CONFIG, fetchFn);
  const result = await client.exchangeCodeForToken("MOCK_CODE");
  assert.equal(result.accessToken, "MOCK_SHORT_TOKEN");
  const url = new URL(fetchFn.calls[0].url);
  assert.equal(url.pathname, "/v21.0/oauth/access_token");
  assert.equal(url.searchParams.get("code"), "MOCK_CODE");
  assert.equal(url.searchParams.get("redirect_uri"), MOCK_CONFIG.redirectUri);
});
test("MOCK: đổi token dài hạn dùng grant_type=fb_exchange_token", async () => {
  const fetchFn = mockFetch(() => ({ access_token: "MOCK_LONG_TOKEN", expires_in: 5184000 }));
  const result = await new MetaClient(MOCK_CONFIG, fetchFn).exchangeLongLivedToken("MOCK_SHORT_TOKEN");
  assert.equal(result.accessToken, "MOCK_LONG_TOKEN");
  assert.equal(new URL(fetchFn.calls[0].url).searchParams.get("grant_type"), "fb_exchange_token");
});
test("MOCK: lấy danh sách Page kèm tasks, bỏ Page không có token, theo pagination Meta", async () => {
  const fetchFn = mockFetch((url) => url.includes("after=CURSOR")
    ? { data: [{ id: "222", name: "Page Hai", access_token: "MOCK_PAGE_TOKEN_2", tasks: ["ANALYZE"] }] }
    : {
        data: [
          { id: "111", name: "Page Một", category: "Shop", access_token: "MOCK_PAGE_TOKEN_1",
            tasks: ["CREATE_CONTENT", "MANAGE"], picture: { data: { url: "https://example.com/a.jpg" } } },
          { id: "333", name: "Page Không Token", tasks: ["CREATE_CONTENT"] },
        ],
        paging: { next: "https://graph.facebook.com/v21.0/me/accounts?after=CURSOR" },
      });
  const pages = await new MetaClient(MOCK_CONFIG, fetchFn).getPages("MOCK_USER_TOKEN");
  assert.equal(pages.length, 2);
  assert.equal(pages[0].pictureUrl, "https://example.com/a.jpg");
  assert.deepEqual(pages[0].tasks, ["CREATE_CONTENT", "MANAGE"]);
  assert.equal(fetchFn.calls[0].init.headers.Authorization, "Bearer MOCK_USER_TOKEN");
});
test("parsePagesResponse/parseGrantedPermissions xử lý dữ liệu rỗng an toàn", () => {
  assert.deepEqual(parsePagesResponse({}), []);
  assert.deepEqual(parsePagesResponse(null), []);
  assert.deepEqual(
    parseGrantedPermissions({ data: [
      { permission: "pages_manage_posts", status: "granted" },
      { permission: "pages_show_list", status: "declined" },
    ] }),
    ["pages_manage_posts"],
  );
});
test("MOCK: Meta trả lỗi 190 thì ném MetaApiError, thông điệp không chứa token", async () => {
  const fetchFn = mockFetch(() => ({ error: { message: "Invalid OAuth access token", code: 190, error_subcode: 463 } }));
  await assert.rejects(
    () => new MetaClient(MOCK_CONFIG, fetchFn).getMe("MOCK_SECRET_TOKEN_VALUE"),
    (err) => err instanceof MetaApiError && err.status === "TOKEN_EXPIRED" && !err.messageVi.includes("MOCK_SECRET"),
  );
});

// ---------- error mapping + status ----------
test("ánh xạ lỗi Meta sang trạng thái + tiếng Việt đúng", () => {
  assert.equal(mapMetaErrorCode(190).status, "TOKEN_EXPIRED");
  assert.match(mapMetaErrorCode(190).messageVi, /hết hạn/);
  assert.equal(mapMetaErrorCode(200).status, "MISSING_PERMISSION");
  assert.equal(mapMetaErrorCode(10).status, "MISSING_PERMISSION");
  for (const code of [4, 17, 32, 613]) assert.equal(mapMetaErrorCode(code).status, "CONNECTION_ERROR");
  assert.match(mapMetaErrorCode(613).messageVi, /giới hạn tần suất/);
  assert.equal(mapMetaErrorCode(null).status, "CONNECTION_ERROR");
});
test("nhãn trạng thái tiếng Việt đúng nguyên văn yêu cầu", () => {
  assert.equal(pageStatusLabel("CONNECTED"), "Đã kết nối");
  assert.equal(pageStatusLabel("NOT_CONNECTED"), "Chưa kết nối");
  assert.equal(pageStatusLabel("AUTHENTICATING"), "Đang xác thực");
  assert.equal(pageStatusLabel("TOKEN_EXPIRED"), "Token hết hạn");
  assert.equal(pageStatusLabel("MISSING_PERMISSION"), "Thiếu quyền truy cập");
  assert.equal(pageStatusLabel("CONNECTION_ERROR"), "Lỗi kết nối");
});
test("chỉ CREATE_CONTENT (+ pages_manage_posts) mới đủ quyền đăng", () => {
  assert.equal(isPublishCapable(["CREATE_CONTENT"], ["pages_manage_posts"]), true);
  assert.equal(isPublishCapable(["ANALYZE", "MODERATE"], ["pages_manage_posts"]), false);
  assert.equal(isPublishCapable(["CREATE_CONTENT"], ["pages_show_list"]), false);
  assert.equal(isPublishCapable([], null), false);
  assert.equal(derivePageStatus({ hasToken: false, tasks: ["CREATE_CONTENT"] }), "NOT_CONNECTED");
  assert.equal(derivePageStatus({ hasToken: true, tasks: ["ANALYZE"] }), "MISSING_PERMISSION");
  assert.equal(derivePageStatus({ hasToken: true, tasks: ["CREATE_CONTENT"], grantedPermissions: ["pages_manage_posts"] }), "CONNECTED");
});

// ---------- RBAC ----------
test("chỉ vai trò quản lý kết nối mới có facebook:manage", () => {
  for (const role of ["SUPER_ADMIN", "ADMIN", "MARKETING_MANAGER"]) assert.equal(hasPermission(role, "facebook:manage"), true);
  for (const role of ["CONTENT_CREATOR", "VIEWER"]) assert.equal(hasPermission(role, "facebook:manage"), false);
});

// ---------- storage layer với DB giả ----------
function fakeDb() {
  const captured = { accounts: [], pages: [], tokens: [], audits: [], deletedTokens: [] };
  const tx = {
    facebookAccount: { upsert: async ({ create }) => { captured.accounts.push(create); return { id: "acc1", ...create }; } },
    facebookPage: { upsert: async ({ create }) => { const row = { id: "row-" + create.pageId, ...create }; captured.pages.push(row); return row; } },
    encryptedPageToken: {
      upsert: async ({ create }) => { captured.tokens.push(create); return create; },
      deleteMany: async ({ where }) => { captured.deletedTokens.push(where); return { count: 1 }; },
    },
    auditLog: { create: async ({ data }) => { captured.audits.push(data); return data; } },
  };
  return { captured, tx, $transaction: async (cb) => cb(tx) };
}
test("lưu kết nối: token mã hoá AES-256-GCM, giải mã đúng, không plaintext trong DB/audit", async () => {
  const key = randomBytes(32);
  const db = fakeDb();
  const result = await saveFacebookConnection(db, {
    organizationId: "org1", userId: "u1",
    fbUser: { id: "fb1", name: "Người Dùng Mẫu" },
    userToken: "MOCK_USER_TOKEN_PLAINTEXT", userTokenExpiresAt: null,
    grantedPermissions: ["pages_show_list", "pages_read_engagement", "pages_manage_posts"],
    pages: [
      { pageId: "111", name: "Page Một", pictureUrl: null, category: "Shop", tasks: ["CREATE_CONTENT"], accessToken: "MOCK_PAGE_TOKEN_1" },
      { pageId: "222", name: "Page Hai", pictureUrl: null, category: null, tasks: ["ANALYZE"], accessToken: "MOCK_PAGE_TOKEN_2" },
    ],
    encryptionKey: key,
  });
  assert.deepEqual(result, { pageCount: 2, publishCapableCount: 1 });
  assert.equal(db.captured.pages[0].status, "CONNECTED");
  assert.equal(db.captured.pages[0].publishCapable, true);
  assert.equal(db.captured.pages[1].status, "MISSING_PERMISSION");
  assert.equal(db.captured.pages[1].publishCapable, false);
  assert.equal(decryptToken(db.captured.tokens[0].ciphertext, key), "MOCK_PAGE_TOKEN_1");
  assert.equal(decryptToken(db.captured.accounts[0].encryptedUserToken, key), "MOCK_USER_TOKEN_PLAINTEXT");
  const dump = JSON.stringify(db.captured);
  assert.ok(!dump.includes("MOCK_PAGE_TOKEN") && !dump.includes("MOCK_USER_TOKEN_PLAINTEXT"));
});
test("DTO Fanpage không bao giờ chứa token/ciphertext", () => {
  const dto = pageToDto({
    id: "r1", pageId: "111", name: "Page", status: "CONNECTED", publishCapable: true,
    tasks: ["CREATE_CONTENT"], permissions: ["pages_manage_posts"],
    token: { id: "t1", ciphertext: "v1.SECRET", expiresAt: null },
    facebookAccount: { displayName: "A", encryptedUserToken: "v1.SECRET2" },
  });
  const dump = JSON.stringify(dto);
  assert.ok(!dump.includes("SECRET") && !dump.includes("ciphertext"));
  assert.equal(dto.hasToken, true);
  assert.equal(dto.statusLabel, "Đã kết nối");
});
test("ngắt kết nối xoá token đã mã hoá và đặt trạng thái Chưa kết nối", async () => {
  const db = fakeDb();
  db.facebookPage = {
    findFirst: async () => ({ id: "row-111", pageId: "111", name: "Page Một", organizationId: "org1", token: { id: "t1" }, facebookAccount: null }),
    update: async ({ data }) => ({ id: "row-111", pageId: "111", name: "Page Một", tasks: [], permissions: [], ...data }),
  };
  db.encryptedPageToken = db.tx.encryptedPageToken;
  db.auditLog = db.tx.auditLog;
  const page = await disconnectPage(db, { organizationId: "org1", userId: "u1", pageRowId: "row-111" });
  assert.equal(db.captured.deletedTokens.length, 1);
  assert.equal(page.status, "NOT_CONNECTED");
  assert.equal(page.statusLabel, "Chưa kết nối");
  assert.equal(page.hasToken, false);
  assert.equal(db.captured.audits[0].action, "facebook.disconnect");
});
