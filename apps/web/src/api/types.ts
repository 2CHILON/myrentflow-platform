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
  terms: Terms | null;
  /** What accepting asks for first; null for staff invitations. */
  firstPayment: {
    dueDate: string;
    lines: FirstPaymentLine[];
    total: number;
  } | null;
}

/** A one-off fee, paid with the first payment. */
export interface Fee {
  label: string;
  amount: number;
}

export interface Terms {
  rentAmount: number;
  depositAmount: number;
  serviceCharge: number;
  /** Day of the month rent is due; null on older tenancies, which follow the property. */
  rentDueDay?: number | null;
  fees?: Fee[];
}

export interface FirstPaymentLine {
  type: ChargeType;
  amount: number;
  items: Fee[] | null;
}

/** A photo of a property or a repair. The link works for at least an hour. */
export interface Photo {
  id: string;
  url: string | null;
  caption: string | null;
  /** True when the person asking added it. */
  yours: boolean;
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
  /** This tenant's own day of the month. */
  rentDueDay: number | null;
  /** Deposit, first month and one-off fees; null once paid, or for someone who already lived there. */
  firstPayment: {
    dueDate: string;
    lines: (FirstPaymentLine & { amountPaid: number })[];
    total: number;
    owed: number;
  } | null;
  unit: { doorNumber: string | null };
  /** Empty for former tenants. */
  images: Photo[];
}

export interface Occupancy {
  units: number;
  filled: number;
  vacant: number;
  soonEmpty: number;
  occupancyPercent: number;
  tenants: number;
}

export interface Tenancy {
  id: string;
  propertyId: string;
  unitId: string;
  startDate: string;
  terms: Terms;
  status: 'active' | 'notice_given' | 'vacated' | 'closed';
  moveOutDate: string | null;
  vacatedAt: string | null;
  doorNumber: string | null;
  /** Without an email if they deleted their account. */
  tenant: { name: string; email: string | null; phone: string | null } | null;
}

export interface Property {
  id: string;
  name: string;
  location: { address?: string; city: string };
  building: { floors: number; unitsPerFloor: number };
  /** For every unit without an amount of its own. */
  defaults: { rentAmount: number; depositAmount: number; serviceCharge: number };
  utilities: { waterRate: number; electricityRate: number; garbageFee: number };
  rentDueDay: number;
  noticeDays: number;
  images: Photo[];
}

/** An invitation as the sender sees it. */
export interface SentInvitation {
  id: string;
  email: string;
  role: Role;
  propertyIds: string[];
  unitId: string | null;
  startDate: string | null;
  status: 'pending' | 'accepted' | 'declined' | 'cancelled' | 'expired';
  expiresAt: string;
}

/** Where rent is paid to. The API never sends the keys back. */
export interface PaymentAccount {
  id: string;
  /** Null: for every property without an account of its own. */
  propertyId: string | null;
  kind: 'till' | 'paybill';
  number: string;
  storeNumber: string | null;
  mode: 'manual' | 'needs_test' | 'automatic';
}

/** Someone who works in the organization; `id` is their membership. */
export interface StaffMember {
  id: string;
  role: 'caretaker' | 'landlord' | 'property_manager';
  /** Empty for property managers, who reach every property. */
  propertyIds: string[];
  isYou: boolean;
  user: { name: string; email: string; phone: string | null } | null;
}

/** `custom`: the unit has its own amount instead of the property's. */
interface UnitAmount {
  amount: number;
  custom: boolean;
}

export interface Unit {
  id: string;
  propertyId: string;
  doorNumber: string;
  floor: number; // 0 is the ground floor
  position: number;
  status: 'vacant' | 'occupied' | 'notice_given';
  rent: UnitAmount;
  deposit: UnitAmount;
  serviceCharge: UnitAmount;
}

export interface Balances {
  owed: number;
  overdue: number;
  balances: {
    tenancyId: string;
    propertyId: string;
    doorNumber: string;
    tenantName: string;
    owed: number;
    overdue: number;
  }[];
}

export type MeterType = 'water' | 'electricity';

export interface Reading {
  id: string;
  unitId: string;
  type: MeterType;
  value: number;
  readAt: string;
  usage: number | null;
  billed: boolean;
  voided: { at: string; reason: string } | null;
}

export interface Meters {
  utilities: { waterRate: number; electricityRate: number; garbageFee: number };
  units: {
    id: string;
    doorNumber: string;
    water: Reading | null;
    electricity: Reading | null;
  }[];
}

export interface Collected {
  expected: number;
  collected: number;
  outstanding: number;
}
type RentFigures = Record<
  'rent' | 'serviceCharge' | 'utilities' | 'fees' | 'total' | 'deposits',
  Collected
>;

export interface RentReport {
  totals: RentFigures;
  properties: ({ id: string; name: string } & RentFigures)[];
}

/** What one property received between two days. */
export interface ReceivedFigures {
  received: number;
  rent: number;
  serviceCharge: number;
  water: number;
  electricity: number;
  garbage: number;
  /** One-off fees paid with a first payment. */
  fees: number;
  paidAhead: number;
  deposits: number;
  outstanding: number;
  repairs: number;
}

export interface ReceivedProperty extends ReceivedFigures {
  id: string;
  name: string;
  payments: {
    id: string;
    paidAt: string;
    doorNumber: string | null;
    tenantName: string | null;
    mpesaReceipt: string | null;
    amount: number;
  }[];
}

export interface RepairReport {
  totals: { repairs: number; cost: number };
  properties: { id: string; name: string; repairs: number; cost: number }[];
}

export interface RefundReport {
  totals: { moveOuts: number; deposits: number; deductions: number; refunded: number };
  refunds: {
    moveOutId: string;
    propertyId: string;
    doorNumber: string | null;
    tenantName: string | null;
    refunded: number;
    transactionCode: string | null;
    completedAt: string;
  }[];
}

export interface OccupancyReport {
  totals: Occupancy;
  properties: ({ id: string; name: string; location: { city: string } } & Occupancy)[];
  growth: { month: string; movedIn: number; movedOut: number; tenants: number }[];
}

/** Only its owner ever gets it. `day` is "2027-01-31", `remindAt` a moment. */
export interface CalendarNote {
  id: string;
  title: string;
  body: string;
  day: string;
  remindAt: string | null;
  reminded: boolean;
}

export interface Notification {
  id: string;
  /** Null for the person's own reminders. */
  organizationId: string | null;
  title: string;
  body: string;
  link: {
    type: 'payment' | 'payment_account' | 'repair' | 'move_out' | 'calendar_note';
    id: string;
  };
  createdAt: string;
  read: boolean;
}

export interface NotificationPage {
  unread: number;
  notifications: Notification[];
  next: string | null;
}

/** Why an account cannot be deleted yet. */
export interface DeletionBlocker {
  reason: 'lives_there' | 'deposit' | 'only_manager';
  message: string;
}

export type EmailSettings = Record<
  'rent_paid' | 'payments_to_confirm' | 'repairs' | 'move_outs' | 'calendar',
  boolean
>;

export type ChargeType =
  'deposit' | 'rent' | 'service' | 'water' | 'electricity' | 'garbage' | 'fees';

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
  /** One-off fees: what the amount is made of. */
  items?: Fee[] | null;
}

export interface Bills {
  owed: number;
  overdue: number;
  credit: number;
  awaitingConfirmation: number;
  charges: Charge[];
}

/** One of the tenant's own meters, newest reading first. */
export interface MyMeter {
  /** Per unit, today. Former tenants do not see it. */
  price: number | null;
  readings: {
    id: string;
    value: number;
    readAt: string;
    /** Null for the first reading: it is only the number to count from. */
    usage: number | null;
    bill: Charge | null;
  }[];
}
export type MyMeters = Record<MeterType, MyMeter>;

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
  tenancyId: string;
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
  /** The staff member who confirmed, rejected or recorded it; null when M-Pesa did. */
  handledBy: string | null;
  reversal: { number: string; of: string | null } | null;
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
  propertyId: string;
  unitId: string | null;
  title: string;
  description: string;
  status: 'open' | 'approved' | 'in_progress' | 'closed';
  reportedBy: string;
  createdAt: string;
  resolution: string | null;
  closedAt: string | null;
  images: Photo[];
  /** Staff, and the tenant who reported it. */
  mayAddPhotos: boolean;
  /** Only sent to staff. */
  costs?: {
    estimated: number | null;
    approved: number;
    approvedBy: string | null;
    needsApproval: boolean;
    final: number | null;
  };
}

export interface RepairWithComments extends Repair {
  comments: { id: string; author: string; body: string; createdAt: string }[];
}

export type RefundTo =
  | { method: 'mpesa'; phone: string }
  | { method: 'bank'; bankName: string; accountName: string; accountNumber: string };

export interface MoveOut {
  id: string;
  tenancyId: string;
  status: 'requested' | 'scheduled' | 'settling' | 'completed' | 'cancelled';
  moveOutDate: string;
  noticeDays: number;
  reason: string | null;
  cancelReason: string | null;
  requestedBy: string;
  refundTo: RefundTo;
  settlement: {
    lines: { label: string; amount: number }[];
    refund: number;
    stillOwed: number;
    /** True if the deposit was paid before MyRentFlow: the landlord may correct it. */
    depositAssumed: boolean;
    deductions: { reason: string; amount: number }[];
  } | null;
  refund: {
    amount: number;
    method: 'mpesa' | 'bank' | null;
    transactionCode: string | null;
    paidOn: string | null;
  } | null;
}

/** Caretakers see dates and statuses, but no money and no bank details. */
type MoneyParts = 'refundTo' | 'settlement' | 'refund';
export type StaffMoveOut = Omit<MoveOut, MoneyParts> & Partial<Pick<MoveOut, MoneyParts>>;
