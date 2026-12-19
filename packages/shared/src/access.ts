/**
 * Roles and permissions for MyRentFlow: the code version of
 * docs/architecture/rbac-matrix.md. The API enforces it; the web app uses the
 * same table to decide which buttons and pages to show.
 *
 * Code always checks a PERMISSION ("may this role approve repairs?"), never a
 * role name, so changing what a role may do means editing this file only.
 * WHICH records a permission applies to is decided separately by scope
 * (organization, properties, tenancy): see docs/architecture/multi-tenancy.md.
 */

export const ROLES = [
  'tenant',
  'former_tenant',
  'caretaker',
  'landlord',
  'property_manager',
] as const;
export type Role = (typeof ROLES)[number];

export const PERMISSIONS = [
  'profile:manage',
  'calendar:manage',
  'tenancy:read',
  'charge:read',
  'payment:create',
  'payment:read',
  'payment:confirm',
  'payment_account:manage',
  'repair:read',
  'repair:create',
  'repair:comment',
  'repair:update',
  'repair:approve',
  'repair:delete',
  'moveout:read',
  'moveout:request',
  'moveout:refund_details',
  'moveout:approve',
  'account:close',
  'property:read',
  'property:upload_media',
  'property:view_3d',
  'stats:occupancy',
  'report:rent',
  'report:repair_costs',
  'meter:read',
  'meter:record',
  'tenant:invite',
  'membership:manage',
  'lease_terms:manage',
  'property:manage',
] as const;
export type Permission = (typeof PERMISSIONS)[number];

const TENANT: readonly Permission[] = [
  'profile:manage',
  'calendar:manage',
  'tenancy:read',
  'charge:read',
  'payment:create',
  'payment:read',
  'repair:read',
  'repair:create',
  'repair:comment',
  'moveout:read',
  'moveout:request',
  'moveout:refund_details',
  'property:read',
];

/**
 * Read-only access to the records of a vacated tenancy (no live property data).
 * The one thing they can still change is where their deposit refund is sent.
 */
const FORMER_TENANT: readonly Permission[] = [
  'profile:manage',
  'tenancy:read',
  'charge:read',
  'payment:read',
  'repair:read',
  'moveout:read',
  'moveout:refund_details',
];

const CARETAKER: readonly Permission[] = [
  'profile:manage',
  'calendar:manage',
  'tenancy:read',
  'charge:read',
  'payment:read',
  'payment:confirm',
  'repair:read',
  'repair:create',
  'repair:comment',
  'repair:update',
  'moveout:read',
  'property:read',
  'property:upload_media',
  'stats:occupancy',
  'meter:record',
];

/** Everything a caretaker can do, plus money, approvals and reports. */
const LANDLORD: readonly Permission[] = [
  ...CARETAKER,
  'repair:approve',
  'repair:delete',
  'moveout:approve',
  'account:close',
  'property:view_3d',
  'report:rent',
  'report:repair_costs',
  'tenant:invite',
];

/** Everything a landlord can do, across the whole organization, plus management. */
const PROPERTY_MANAGER: readonly Permission[] = [
  ...LANDLORD,
  'meter:read',
  'membership:manage',
  'lease_terms:manage',
  'property:manage',
  'payment_account:manage',
];

export const ROLE_PERMISSIONS: Readonly<Record<Role, ReadonlySet<Permission>>> = {
  tenant: new Set(TENANT),
  former_tenant: new Set(FORMER_TENANT),
  caretaker: new Set(CARETAKER),
  landlord: new Set(LANDLORD),
  property_manager: new Set(PROPERTY_MANAGER),
};

export function hasPermission(role: Role, permission: Permission): boolean {
  return ROLE_PERMISSIONS[role].has(permission);
}

export function isRole(value: unknown): value is Role {
  return typeof value === 'string' && (ROLES as readonly string[]).includes(value);
}
