import type { Role } from '@myrentflow/shared';

/** What the API answers; see docs/api. Dates arrive as ISO text. */
export interface Membership {
  id: string;
  role: Role;
  organization: { id: string; name: string | null };
}

export interface Me {
  user: { id: string; name: string; email: string; phone: string | null };
  memberships: Membership[];
}

export interface MyInvitation {
  id: string;
  role: Role;
  organization: string | null;
  properties: (string | null)[];
  doorNumber: string | null;
  startDate: string | null;
  terms: { rentAmount: number; depositAmount: number; serviceCharge: number } | null;
}

export interface MyHome {
  tenancy: {
    status: 'active' | 'notice_given' | 'vacated' | 'closed';
    startDate: string;
    moveOutDate: string | null;
    vacatedAt: string | null;
  };
  property: { name: string | null; location: { address?: string; city: string } | null };
  unit: { doorNumber: string | null };
}

export interface Occupancy {
  units: number;
  filled: number;
  vacant: number;
  soonEmpty: number;
  occupancyPercent: number;
  tenants: number;
}

export interface OccupancyReport {
  totals: Occupancy;
  properties: ({ id: string; name: string; location: { city: string } } & Occupancy)[];
}

export interface Notification {
  id: string;
  title: string;
  body: string;
  createdAt: string;
  read: boolean;
}

export interface NotificationPage {
  unread: number;
  notifications: Notification[];
  next: string | null;
}

export type EmailSettings = Record<
  'rent_paid' | 'payments_to_confirm' | 'repairs' | 'move_outs',
  boolean
>;
