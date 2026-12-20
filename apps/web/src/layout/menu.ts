import { hasPermission, type Permission, type Role } from '@myrentflow/shared';
import {
  Bell,
  Building2,
  CalendarDays,
  ChartColumn,
  DoorOpen,
  Gauge,
  House,
  Menu,
  ReceiptText,
  UserCog,
  UserPlus,
  Users,
  Wallet,
  Wrench,
  type LucideIcon,
} from 'lucide-react';
import { isTenant } from '../lib/format';

interface MenuItem {
  to: string;
  label: string;
  icon: LucideIcon;
  /** Only shown to roles with this permission. Left out: everyone. */
  permission?: Permission;
  /** Pages about one's own home, or about the homes of others. Left out: both. */
  only?: 'tenant' | 'staff';
  /** On phones there is no room for it: it is on the "More" page instead. */
  inMore?: boolean;
  onlyOnPhones?: boolean;
}

/**
 * One list for all roles; profile, settings and log out are in account.tsx.
 * Hiding an item is only for convenience: the API checks every request itself,
 * so knowing a hidden address gains nothing.
 */
const items: MenuItem[] = [
  { to: '/', label: 'Home', icon: House },
  { to: '/bills', label: 'Bills', icon: ReceiptText, permission: 'charge:read', only: 'tenant' },
  { to: '/meters', label: 'Meters', icon: Gauge, permission: 'charge:read', only: 'tenant' },
  { to: '/payments', label: 'Payments', icon: ReceiptText, permission: 'payment:confirm' },
  { to: '/repairs', label: 'Repairs', icon: Wrench, permission: 'repair:read' },
  {
    to: '/properties',
    label: 'Properties',
    icon: Building2,
    permission: 'property:read',
    only: 'staff',
    inMore: true,
  },
  {
    to: '/tenants',
    label: 'Tenants',
    icon: Users,
    permission: 'tenancy:read',
    only: 'staff',
    inMore: true,
  },
  { to: '/meters', label: 'Meters', icon: Gauge, permission: 'meter:read', inMore: true },
  {
    to: '/move-outs',
    label: 'Moving out',
    icon: DoorOpen,
    permission: 'moveout:read',
    only: 'staff',
    inMore: true,
  },
  { to: '/reports', label: 'Reports', icon: ChartColumn, permission: 'report:rent', inMore: true },
  {
    to: '/invitations',
    label: 'Invitations',
    icon: UserPlus,
    permission: 'tenant:invite',
    inMore: true,
  },
  { to: '/staff', label: 'Staff', icon: UserCog, permission: 'membership:manage', inMore: true },
  {
    to: '/payment-accounts',
    label: 'Payment accounts',
    icon: Wallet,
    permission: 'payment_account:manage',
    inMore: true,
  },
  // Tenants have no "More" page: on phones, a button on their home page opens it.
  {
    to: '/calendar',
    label: 'Calendar',
    icon: CalendarDays,
    permission: 'calendar:manage',
    inMore: true,
  },
  { to: '/notifications', label: 'Notifications', icon: Bell },
  { to: '/more', label: 'More', icon: Menu, only: 'staff', onlyOnPhones: true },
];

export const menuFor = (role: Role | undefined, list: MenuItem[] = items) =>
  list.filter(
    ({ permission, only }) =>
      (!permission || (role && hasPermission(role, permission))) &&
      (!only || (only === 'tenant') === isTenant(role)),
  );
