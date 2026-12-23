import { test } from "node:test";
import assert from "node:assert/strict";
import { hasPermission, permissionsForRole } from "../src/utils/rbac.ts";
import { assertSameOrganization, tenantWhere, canAccessResource } from "../src/utils/tenant.ts";
test("SUPER_ADMIN có mọi quyền", () => {
  for (const p of ["facebook:manage","users:manage","settings:manage"]) assert.equal(hasPermission("SUPER_ADMIN", p), true);
});
test("VIEWER chỉ xem phân tích", () => {
  assert.equal(hasPermission("VIEWER", "analytics:view"), true);
  assert.equal(hasPermission("VIEWER", "content:create"), false);
  assert.equal(hasPermission("VIEWER", "facebook:manage"), false);
});
test("CONTENT_CREATOR không quản lý Fanpage/người dùng", () => {
  assert.equal(hasPermission("CONTENT_CREATOR", "content:create"), true);
  assert.equal(hasPermission("CONTENT_CREATOR", "facebook:manage"), false);
  assert.equal(hasPermission("CONTENT_CREATOR", "users:manage"), false);
});
test("MARKETING_MANAGER lên lịch được nhưng không quản lý người dùng", () => {
  assert.equal(hasPermission("MARKETING_MANAGER", "content:schedule"), true);
  assert.equal(hasPermission("MARKETING_MANAGER", "users:manage"), false);
});
test("role lạ không có quyền nào", () => {
  assert.deepEqual(permissionsForRole("KHONG_TON_TAI"), []);
  assert.equal(hasPermission("KHONG_TON_TAI", "analytics:view"), false);
});
test("tenant: cùng tổ chức mới truy cập được", () => {
  assert.equal(assertSameOrganization("org1", "org1"), true);
  assert.equal(assertSameOrganization("org1", "org2"), false);
  assert.equal(assertSameOrganization("", "org1"), false);
  assert.equal(assertSameOrganization(null, null), false);
});
test("tenantWhere luôn gắn organizationId và từ chối khi thiếu", () => {
  assert.deepEqual(tenantWhere("org1", { status: "DRAFT" }), { status: "DRAFT", organizationId: "org1" });
  assert.throws(() => tenantWhere("", {}));
});
test("canAccessResource: cross-org bị chặn, SUPER_ADMIN được phép", () => {
  assert.equal(canAccessResource({ organizationId: "org1", role: "ADMIN" }, { organizationId: "org2" }), false);
  assert.equal(canAccessResource({ organizationId: "org1", role: "ADMIN" }, { organizationId: "org1" }), true);
  assert.equal(canAccessResource({ organizationId: "org1", role: "SUPER_ADMIN" }, { organizationId: "org2" }), true);
});
