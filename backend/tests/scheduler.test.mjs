import { test } from "node:test";
import assert from "node:assert/strict";
import { idempotencyKey, backoffDelayMs, isValidTimezone, DEFAULT_TIMEZONE, PUBLISH_JOB_OPTIONS } from "../src/utils/scheduler.ts";
test("idempotency key ổn định cho cùng post+page+thời điểm", () => {
  const a = idempotencyKey("post1", "page1", "2027-01-01T02:00:00.000Z");
  const b = idempotencyKey("post1", "page1", "2027-01-01T09:00:00+07:00"); // cùng thời điểm, khác múi giờ
  assert.equal(a, b);
  assert.match(a, /^[0-9a-f]{64}$/);
});
test("khác post/page/thời điểm cho key khác nhau", () => {
  const base = idempotencyKey("post1", "page1", "2027-01-01T02:00:00Z");
  assert.notEqual(base, idempotencyKey("post2", "page1", "2027-01-01T02:00:00Z"));
  assert.notEqual(base, idempotencyKey("post1", "page2", "2027-01-01T02:00:00Z"));
  assert.notEqual(base, idempotencyKey("post1", "page1", "2027-01-01T03:00:00Z"));
});
test("thời gian không hợp lệ bị từ chối", () => {
  assert.throws(() => idempotencyKey("p", "pg", "khong-phai-ngay"));
});
test("backoff tăng theo cấp số nhân và bị chặn ở mức trần", () => {
  assert.equal(backoffDelayMs(1), 30000);
  assert.equal(backoffDelayMs(2), 60000);
  assert.equal(backoffDelayMs(3), 120000);
  assert.equal(backoffDelayMs(20), 30 * 60 * 1000);
  assert.throws(() => backoffDelayMs(0));
});
test("múi giờ mặc định Asia/Ho_Chi_Minh và kiểm tra hợp lệ", () => {
  assert.equal(DEFAULT_TIMEZONE, "Asia/Ho_Chi_Minh");
  assert.equal(isValidTimezone("Asia/Ho_Chi_Minh"), true);
  assert.equal(isValidTimezone("Khong/Ton_Tai"), false);
});
test("cấu hình retry BullMQ: 5 lần, exponential backoff", () => {
  assert.equal(PUBLISH_JOB_OPTIONS.attempts, 5);
  assert.equal(PUBLISH_JOB_OPTIONS.backoff.type, "exponential");
});
