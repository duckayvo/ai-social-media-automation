// Organization tenant isolation: every org-scoped query must carry organizationId,
// and a resource is only accessible when its organizationId matches the caller's.
export function assertSameOrganization(callerOrgId, resourceOrgId) {
    return Boolean(callerOrgId) && Boolean(resourceOrgId) && callerOrgId === resourceOrgId;
}
export function tenantWhere(organizationId, where = {}) {
    if (!organizationId)
        throw new Error("Thiếu organizationId — từ chối truy vấn không có phạm vi tổ chức");
    return { ...where, organizationId };
}
export function canAccessResource(caller, resource) {
    if (caller.role === "SUPER_ADMIN")
        return true; // platform operator only; still audit-logged by callers
    return assertSameOrganization(caller.organizationId, resource.organizationId);
}
