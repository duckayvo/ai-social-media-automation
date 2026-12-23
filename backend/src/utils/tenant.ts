// Organization tenant isolation: every org-scoped query must carry organizationId,
// and a resource is only accessible when its organizationId matches the caller's.
export function assertSameOrganization(callerOrgId: string | null | undefined, resourceOrgId: string | null | undefined): boolean {
  return Boolean(callerOrgId) && Boolean(resourceOrgId) && callerOrgId === resourceOrgId;
}
export function tenantWhere<T extends Record<string, unknown>>(organizationId: string, where: T = {} as T): T & { organizationId: string } {
  if (!organizationId) throw new Error("Thiếu organizationId — từ chối truy vấn không có phạm vi tổ chức");
  return { ...where, organizationId };
}
export function canAccessResource(caller: { organizationId: string; role: string }, resource: { organizationId: string }): boolean {
  if (caller.role === "SUPER_ADMIN") return true; // platform operator only; still audit-logged by callers
  return assertSameOrganization(caller.organizationId, resource.organizationId);
}
