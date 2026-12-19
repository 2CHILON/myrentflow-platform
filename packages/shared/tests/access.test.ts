import { describe, expect, it } from 'vitest';
import { hasPermission, isRole, PERMISSIONS, ROLE_PERMISSIONS, ROLES } from '../src/access.js';

describe('role permissions (docs/architecture/rbac-matrix.md)', () => {
  it('builds up: caretaker ⊂ landlord ⊂ property manager', () => {
    for (const permission of ROLE_PERMISSIONS.caretaker) {
      expect(hasPermission('landlord', permission)).toBe(true);
    }
    for (const permission of ROLE_PERMISSIONS.landlord) {
      expect(hasPermission('property_manager', permission)).toBe(true);
    }
  });

  it('gives the property manager every permission except tenant-only actions', () => {
    const tenantOnly = ['payment:create', 'moveout:request', 'moveout:refund_details'];
    for (const permission of PERMISSIONS) {
      expect(hasPermission('property_manager', permission)).toBe(!tenantOnly.includes(permission));
    }
  });

  it('keeps a former tenant read-only and away from live property data', () => {
    const allowed = [...ROLE_PERMISSIONS.former_tenant];
    const own = ['profile:manage', 'moveout:refund_details'];
    expect(allowed.every((p) => p.endsWith(':read') || own.includes(p))).toBe(true);
    expect(hasPermission('former_tenant', 'property:read')).toBe(false);
    expect(hasPermission('former_tenant', 'repair:create')).toBe(false);
  });

  it.each([
    ['tenant', 'payment:create', true],
    ['tenant', 'moveout:request', true],
    ['tenant', 'repair:approve', false],
    ['former_tenant', 'repair:read', true],
    ['tenant', 'report:rent', false],
    ['caretaker', 'repair:update', true],
    ['caretaker', 'repair:approve', false],
    ['caretaker', 'moveout:approve', false],
    ['landlord', 'moveout:approve', true],
    ['landlord', 'property:view_3d', true],
    ['tenant', 'payment:confirm', false],
    ['caretaker', 'payment:confirm', true],
    ['landlord', 'payment_account:manage', false],
    ['property_manager', 'payment_account:manage', true],
    ['caretaker', 'tenant:invite', false],
    ['landlord', 'tenant:invite', true],
    ['landlord', 'membership:manage', false],
    ['caretaker', 'meter:read', true],
    ['landlord', 'meter:read', true],
    ['tenant', 'meter:read', false],
    ['property_manager', 'lease_terms:manage', true],
  ] as const)('%s → %s: %s', (role, permission, expected) => {
    expect(hasPermission(role, permission)).toBe(expected);
  });

  it('only lets tenants pay rent', () => {
    const payers = ROLES.filter((role) => hasPermission(role, 'payment:create'));
    expect(payers).toEqual(['tenant']);
  });

  it('recognises valid role names only', () => {
    expect(isRole('landlord')).toBe(true);
    expect(isRole('admin')).toBe(false);
    expect(isRole(undefined)).toBe(false);
  });
});
