// Khoá ngoài tài khoản quản trị bản Windows: phát hiện thiết lập lần đầu,
// mã đặt lại mật khẩu ghi vào app-data, cập nhật không cần đăng nhập.
process.env.JWT_SECRET = "test-jwt-secret-desktop-reset-0123456789";
process.env.APP_MODE = "development";
process.env.DESKTOP_MODE = "true";
delete process.env.DATABASE_URL;
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const { desktopSetupState } = await import("../src/desktop/desktopConfig.ts");
const {
  requestAdminReset, verifyAdminResetCode, clearAdminReset,
  ADMIN_RESET_CODE_FILE, ADMIN_RESET_STATE_FILE,
} = await import("../src/desktop/desktopAdminReset.ts");
const { createApp } = await import("../src/app.ts");

test("phát hiện thiết lập: 0 người dùng = thiết lập, >0 = đăng nhập, lỗi DB = báo lỗi", () => {
  assert.deepEqual(desktopSetupState(0), { databaseReady: true, setupRequired: true });
  assert.deepEqual(desktopSetupState(1), { databaseReady: true, setupRequired: false });
  assert.deepEqual(desktopSetupState(null), { databaseReady: false, setupRequired: false });
  assert.deepEqual(desktopSetupState(-1), { databaseReady: false, setupRequired: false });
});

test("không có tài khoản admin mặc định/seed trong bản desktop", () => {
  const seed = readFileSync(new URL("../prisma/seed.ts", import.meta.url), "utf8");
  assert.ok(!/user\.create|passwordHash|admin@/i.test(seed), "seed không được tạo người dùng");
});

test("mã đặt lại: ghi tệp mã, trạng thái chỉ giữ bản băm, đúng mã qua, dùng xong xoá", () => {
  const dir = mkdtempSync(join(tmpdir(), "asma-reset-"));
  const { codeFile, expiresAt } = requestAdminReset(dir);
  assert.ok(codeFile.endsWith(ADMIN_RESET_CODE_FILE));
  const text = readFileSync(codeFile, "utf8");
  const code = text.match(/Mã của bạn: (\d{6})/)[1];
  const stateRaw = readFileSync(join(dir, ADMIN_RESET_STATE_FILE), "utf8");
  assert.ok(!stateRaw.includes(code), "trạng thái không chứa mã rõ");
  assert.ok(new Date(expiresAt).getTime() > Date.now());
  assert.deepEqual(verifyAdminResetCode(dir, code), { ok: true });
  clearAdminReset(dir);
  assert.ok(!existsSync(codeFile));
  assert.equal(verifyAdminResetCode(dir, code).reason, "no_code");
});

test("mã đặt lại: sai mã đếm lần thử, quá 5 lần huỷ mã; mã hết hạn bị từ chối", () => {
  const dir = mkdtempSync(join(tmpdir(), "asma-reset-"));
  const { codeFile } = requestAdminReset(dir);
  const code = readFileSync(codeFile, "utf8").match(/Mã của bạn: (\d{6})/)[1];
  const wrong = code === "000000" ? "111111" : "000000";
  for (let i = 0; i < 4; i++) {
    const r = verifyAdminResetCode(dir, wrong);
    assert.equal(r.reason, "wrong_code");
    assert.equal(r.attemptsLeft, 4 - i);
  }
  assert.equal(verifyAdminResetCode(dir, wrong).reason, "too_many_attempts");
  assert.equal(verifyAdminResetCode(dir, code).reason, "no_code");

  const past = new Date(Date.now() - 20 * 60 * 1000);
  const again = requestAdminReset(dir, past);
  const code2 = readFileSync(again.codeFile, "utf8").match(/Mã của bạn: (\d{6})/)[1];
  assert.equal(verifyAdminResetCode(dir, code2).reason, "expired");
  assert.ok(!existsSync(again.codeFile), "mã hết hạn tự xoá tệp");
});

let server; let base;
before(async () => {
  server = createApp().listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  base = "http://127.0.0.1:" + server.address().port;
});
after(() => server?.close());

test("API: DB chưa sẵn sàng thì status 503 databaseReady=false, không giả vờ đăng nhập", async () => {
  const res = await fetch(base + "/api/desktop/status");
  assert.equal(res.status, 503);
  const body = await res.json();
  assert.equal(body.desktop, true);
  assert.equal(body.databaseReady, false);
  assert.equal(body.setupRequired, false);
  assert.match(body.error, /cơ sở dữ liệu/);
});

test("API: đặt lại mật khẩu khi DB chưa sẵn sàng báo 503 rõ ràng", async () => {
  const res = await fetch(base + "/api/desktop/admin-reset/request", {
    method: "POST", headers: { "content-type": "application/json" }, body: "{}",
  });
  assert.equal(res.status, 503);
  const bad = await fetch(base + "/api/desktop/admin-reset/confirm", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ code: "123", newPassword: "matkhau123" }),
  });
  // Chưa bootstrap thư mục dữ liệu (môi trường test) -> 503 trước cả kiểm tra mã.
  assert.equal(bad.status, 503);
});

test("API: kiểm tra cập nhật từ màn hình đăng nhập không cần đăng nhập (không 401)", async () => {
  const res = await fetch(base + "/api/desktop/update/check");
  assert.notEqual(res.status, 401);
  assert.ok([200, 502].includes(res.status), "200 có mạng / 502 mất mạng, đều không chặn đăng nhập");
  const body = await res.json();
  assert.ok(body.currentVersion, "luôn báo phiên bản hiện tại");
  // Quay lui vẫn cần đăng nhập quản trị.
  const rollback = await fetch(base + "/api/desktop/update/rollback", {
    method: "POST", headers: { "content-type": "application/json" }, body: "{}",
  });
  assert.equal(rollback.status, 401);
});
