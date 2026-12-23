export declare const ROLES: readonly ["SUPER_ADMIN", "ADMIN", "MARKETING_MANAGER", "CONTENT_CREATOR", "VIEWER"];
export type Role = typeof ROLES[number];
export declare const PERMISSIONS: readonly ["facebook:manage", "content:view", "content:create", "content:edit", "content:delete", "content:schedule", "media:view", "media:manage", "analytics:view", "users:manage", "ai:view", "ai:generate", "ai:configure", "settings:manage", "content:publish"];
export type Permission = typeof PERMISSIONS[number];
export declare function hasPermission(role: string, permission: Permission): boolean;
export declare function permissionsForRole(role: string): Permission[];
