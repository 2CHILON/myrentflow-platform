import { hasPermission, type Permission, type Role } from '@myrentflow/shared';
import { Bell, House, Settings, type LucideIcon } from 'lucide-react';

interface MenuItem {
  to: string;
  label: string;
  icon: LucideIcon;
  /** Only shown to roles with this permission. Left out: everyone. */
  permission?: Permission;
}

/**
 * One list for all roles. Hiding an item is only for convenience: the API
 * checks every request itself, so knowing a hidden address gains nothing.
 */
const items: MenuItem[] = [
  { to: '/', label: 'Home', icon: House },
  { to: '/notifications', label: 'Notifications', icon: Bell },
  { to: '/settings', label: 'Settings', icon: Settings },
];

export const menuFor = (role: Role | undefined, list: MenuItem[] = items) =>
  list.filter(({ permission }) => !permission || (role && hasPermission(role, permission)));
