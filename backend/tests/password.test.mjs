import { test } from "node:test";
import assert from "node:assert/strict";
import { hashPassword, verifyPassword } from "../src/utils/password.ts";
test("hash + verify đúng mật khẩu", async () => {
  const h = await hashPassword("MatKhau123!");
  assert.match(h, /^scrypt\$/);
  assert.equal(await verifyPassword("MatKhau123!", h), true);
});
test("sai mật khẩu bị từ chối", async () => {
  const h = await hashPassword("MatKhau123!");
  assert.equal(await verifyPassword("sai-mat-khau", h), false);
});
test("hai lần hash cho kết quả khác nhau (salt ngẫu nhiên)", async () => {
  assert.notEqual(await hashPassword("MatKhau123!"), await hashPassword("MatKhau123!"));
});
test("mật khẩu ngắn hơn 8 ký tự bị từ chối", async () => {
  await assert.rejects(() => hashPassword("1234567"));
});
test("hash hỏng không xác thực được", async () => {
  assert.equal(await verifyPassword("MatKhau123!", "khong-phai-hash"), false);
});
