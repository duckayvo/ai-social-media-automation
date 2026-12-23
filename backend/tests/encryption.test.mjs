import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { encryptToken, decryptToken, loadEncryptionKey } from "../src/utils/encryption.ts";
const key = randomBytes(32);
test("mã hoá rồi giải mã trả đúng token gốc", () => {
  const cipher = encryptToken("EAAB-example-page-token", key);
  assert.match(cipher, /^v1\./);
  assert.ok(!cipher.includes("EAAB-example"));
  assert.equal(decryptToken(cipher, key), "EAAB-example-page-token");
});
test("cùng plaintext cho ciphertext khác nhau (IV ngẫu nhiên)", () => {
  assert.notEqual(encryptToken("abc", key), encryptToken("abc", key));
});
test("sai khoá thì giải mã thất bại", () => {
  const cipher = encryptToken("secret-token", key);
  assert.throws(() => decryptToken(cipher, randomBytes(32)));
});
test("ciphertext bị sửa thì bị phát hiện (GCM auth tag)", () => {
  const parts = encryptToken("secret-token", key).split(".");
  parts[3] = Buffer.from("tampered!!").toString("base64");
  assert.throws(() => decryptToken(parts.join("."), key));
});
test("loadEncryptionKey kiểm tra độ dài 32 byte", () => {
  assert.equal(loadEncryptionKey(randomBytes(32).toString("base64")).length, 32);
  assert.throws(() => loadEncryptionKey(randomBytes(16).toString("base64")));
  assert.throws(() => loadEncryptionKey(undefined));
});
