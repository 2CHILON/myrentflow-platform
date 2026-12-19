import { hasPermission, type Permission, type Role } from '@myrentflow/shared';
import { Bell, House, ReceiptText, Settings, Wrench, type LucideIcon } from 'lucide-react';
import { isTenant } from '../lib/format';

interface MenuItem {
  to: string;
  label: string;
  icon: LucideIcon;
  /** Only shown to roles with this permission. Left out: everyone. */
  permission?: Permission;
  /** Pages about one's own home. */
  tenantOnly?: boolean;
}

/**
 * One list for all roles. Hiding an item is only for convenience: the API
 * checks every request itself, so knowing a hidden address gains nothing.
 */
const items: MenuItem[] = [
  { to: '/', label: 'Home', icon: House },
  { to: '/bills', label: 'Bills', icon: ReceiptText, permission: 'charge:read', tenantOnly: true },
  { to: '/repairs', label: 'Repairs', icon: Wrench, permission: 'repair:read', tenantOnly: true },
  { to: '/notifications', label: 'Notifications', icon: Bell },
  { to: '/settings', label: 'Settings', icon: Settings },
];

export const menuFor = (role: Role | undefined, list: MenuItem[] = items) =>
  list.filter(
    ({ permission, tenantOnly }) =>
      (!permission || (role && hasPermission(role, permission))) && (!tenantOnly || isTenant(role)),
  );
