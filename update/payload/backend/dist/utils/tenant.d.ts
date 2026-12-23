export declare function assertSameOrganization(callerOrgId: string | null | undefined, resourceOrgId: string | null | undefined): boolean;
export declare function tenantWhere<T extends Record<string, unknown>>(organizationId: string, where?: T): T & {
    organizationId: string;
};
export declare function canAccessResource(caller: {
    organizationId: string;
    role: string;
}, resource: {
    organizationId: string;
}): boolean;
