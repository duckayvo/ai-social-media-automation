export const ROLES = ["SUPER_ADMIN", "ADMIN", "MARKETING_MANAGER", "CONTENT_CREATOR", "VIEWER"] as const;
export type Role = typeof ROLES[number];
export const PERMISSIONS = [
  "facebook:manage", "content:view", "content:create", "content:edit", "content:delete", "content:schedule",
  "media:view", "media:manage", "analytics:view", "users:manage", "ai:view", "ai:generate", "ai:configure", "settings:manage", "content:publish",
] as const;
export type Permission = typeof PERMISSIONS[number];
const MATRIX: Record<Role, Permission[]> = {
  SUPER_ADMIN: [...PERMISSIONS],
  ADMIN: ["facebook:manage","content:view","content:create","content:edit","content:delete","content:schedule","content:publish","media:view","media:manage","analytics:view","users:manage","ai:view","ai:generate","ai:configure"],
  MARKETING_MANAGER: ["facebook:manage","content:view","content:create","content:edit","content:delete","content:schedule","content:publish","media:view","media:manage","analytics:view","ai:view","ai:generate","ai:configure"],
  CONTENT_CREATOR: ["content:view","content:create","content:edit","content:delete","content:schedule","media:view","media:manage","analytics:view","ai:view","ai:generate"],
  VIEWER: ["content:view","media:view","analytics:view","ai:view"],
};
export function hasPermission(role: string, permission: Permission): boolean {
  return (MATRIX as Record<string, Permission[]>)[role]?.includes(permission) ?? false;
}
export function permissionsForRole(role: string): Permission[] {
  return [...((MATRIX as Record<string, Permission[]>)[role] ?? [])];
}
