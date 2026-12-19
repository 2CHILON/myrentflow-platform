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
  property: {
    name: string | null;
    location: { address?: string; city: string } | null;
    noticeDays: number | null;
  };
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
  organizationId: string;
  title: string;
  body: string;
  link: { type: 'payment' | 'payment_account' | 'repair' | 'move_out'; id: string };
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

export type ChargeType = 'deposit' | 'rent' | 'service' | 'water' | 'electricity' | 'garbage';

export interface Charge {
  id: string;
  type: ChargeType;
  period: string; // "2027-01"
  amount: number;
  amountPaid: number;
  status: 'unpaid' | 'partly_paid' | 'paid';
  dueDate: string;
  overdue: boolean;
  meter: { previous: number; current: number; usage: number; rate: number } | null;
}

export interface Bills {
  owed: number;
  overdue: number;
  credit: number;
  awaitingConfirmation: number;
  charges: Charge[];
}

export type PaymentOptions =
  | { mode: 'none' }
  | {
      mode: 'prompt' | 'manual';
      kind: 'till' | 'paybill';
      number: string;
      accountNumber: string | null;
    };

export interface Payment {
  id: string;
  method: 'mpesa' | 'bank' | 'deposit';
  amount: number;
  status:
    | 'pending'
    | 'unconfirmed'
    | 'confirmed'
    | 'failed'
    | 'reported'
    | 'rejected'
    | 'reversed'
    | 'reversal';
  failureReason: string | null;
  createdAt: string;
  reportedCode: string | null;
  receipt: {
    number: string;
    mpesaReceipt: string | null;
    paidAt: string | null;
    recordedAt: string | null;
    recordedBy: string;
    refunded: number;
    paidFor: { type: ChargeType; period: string; amount: number }[];
    credit: number;
  } | null;
}

export interface Repair {
  id: string;
  title: string;
  description: string;
  status: 'open' | 'approved' | 'in_progress' | 'closed';
  reportedBy: string;
  createdAt: string;
  resolution: string | null;
  closedAt: string | null;
}

export interface RepairWithComments extends Repair {
  comments: { id: string; author: string; body: string; createdAt: string }[];
}

export type RefundTo =
  | { method: 'mpesa'; phone: string }
  | { method: 'bank'; bankName: string; accountName: string; accountNumber: string };

export interface MoveOut {
  id: string;
  status: 'requested' | 'scheduled' | 'settling' | 'completed' | 'cancelled';
  moveOutDate: string;
  noticeDays: number;
  cancelReason: string | null;
  requestedBy: string;
  refundTo: RefundTo;
  settlement: {
    lines: { label: string; amount: number }[];
    refund: number;
    stillOwed: number;
  } | null;
  refund: {
    amount: number;
    method: 'mpesa' | 'bank' | null;
    transactionCode: string | null;
    paidOn: string | null;
  } | null;
}
