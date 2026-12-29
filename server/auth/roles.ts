const permissions = {
    admin: ["analytics:read", "management:read", "admin:read"],
    management: ["analytics:read", "management:read"],
    staff: ["analytics:read"],
} as const;

export type AnalyticsRole = keyof typeof permissions;
type Permission = (typeof permissions)[AnalyticsRole][number];

export function isAnalyticsRole(value: unknown): value is AnalyticsRole {
    return typeof value === "string" && Object.hasOwn(permissions, value);
}

export function hasPermission(roles: readonly AnalyticsRole[], permission: Permission) {
    return roles.some((role) => (permissions[role] as readonly Permission[]).includes(permission));
}

export function highestRole(roles: readonly AnalyticsRole[]) {
    return (["admin", "management", "staff"] as const).find((role) => roles.includes(role));
}
