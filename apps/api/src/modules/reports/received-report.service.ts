import type { Scope } from '../access/scope.js';
import { scopedRepository } from '../access/scoped-repository.js';
import { ChargeModel, type ChargeDocument } from '../billing/charge.model.js';
import { PaymentModel, type PaymentDocument } from '../payments/payment.model.js';
import { PropertyModel } from '../properties/property.model.js';
import { UnitModel } from '../properties/unit.model.js';
import { RepairModel } from '../repairs/repair.model.js';
import { TenancyModel } from '../tenancies/tenancy.model.js';
import { UserModel } from '../users/user.model.js';

/** Days start at midnight in Kenya, so a month matches the M-Pesa statement. */
const startOfDay = (day: string) => new Date(`${day}T00:00:00+03:00`);
const DAY = 24 * 60 * 60 * 1000;

const add = <T>(list: T[], pick: (item: T) => number) =>
  list.reduce((sum, item) => sum + pick(item), 0);

/** Typed in by staff or the tenant, or else the moment Safaricom confirmed it. */
const paidAt = (payment: PaymentDocument) => payment.paidOn ?? payment.confirmedAt!;

/** What the part of a payment for these kinds of bills was. */
const usedFor = (payment: PaymentDocument, ...types: string[]) =>
  add(
    payment.allocations.filter(({ type }) => types.includes(type)),
    ({ amount }) => amount,
  );
/** Deposits are held for the tenant, so they do not count as received. */
const withoutDeposit = (payment: PaymentDocument) => payment.amount - usedFor(payment, 'deposit');

function summarize(payments: PaymentDocument[]) {
  const total = (...types: string[]) => add(payments, (payment) => usedFor(payment, ...types));
  return {
    received: add(payments, withoutDeposit),
    rent: total('rent'),
    serviceCharge: total('service'),
    water: total('water'),
    electricity: total('electricity'),
    garbage: total('garbage'),
    /** One-off fees paid with a first payment, such as a key fee. */
    fees: total('fees'),
    /** Not used for a bill yet, or paid back when the tenant left. */
    paidAhead: add(
      payments,
      ({ amount, allocations }) => amount - add(allocations, (a) => a.amount),
    ),
    deposits: total('deposit'),
  };
}

/**
 * The money that came in from one day up to and including another, per
 * property. Unlike the rent report it counts the day the money arrived, not the
 * month of the bill. Nothing arrives when a deposit pays a bill, so that is
 * left out, and so are reversed payments.
 */
export async function getReceivedReport(scope: Scope, from: string, to: string) {
  const during = { $gte: startOfDay(from), $lt: new Date(startOfDay(to).getTime() + DAY) };
  const ofProperty = { property: 'propertyId' };
  const [properties, payments, openCharges, repairs] = await Promise.all([
    scopedRepository(PropertyModel, scope, { property: '_id' }).find().sort({ name: 1 }),
    scopedRepository(PaymentModel, scope, ofProperty)
      .find({
        status: 'confirmed',
        method: { $ne: 'deposit' },
        $or: [{ paidOn: during }, { paidOn: null, confirmedAt: during }],
      })
      .sort({ _id: 1 }), // payments of one day stay in the order they were made
    scopedRepository(ChargeModel, scope, ofProperty).find({
      type: { $ne: 'deposit' },
      dueDate: { $lt: during.$lt },
      $expr: { $lt: ['$amountPaid', '$amount'] },
    }),
    scopedRepository(RepairModel, scope, ofProperty).find({ status: 'closed', closedAt: during }),
  ]);
  const [units, tenancies] = await Promise.all([
    UnitModel.find({ _id: { $in: payments.map((p) => p.unitId) } }),
    TenancyModel.find({ _id: { $in: payments.map((p) => p.tenancyId) } }),
  ]);
  const users = await UserModel.find({ _id: { $in: tenancies.map((t) => t.tenantUserId) } });
  const doors = new Map(units.map((unit) => [unit.id as string, unit.doorNumber]));
  const names = new Map(users.map((user) => [user.id as string, user.name]));
  const tenants = new Map(
    tenancies.map((t) => [t.id as string, names.get(t.tenantUserId.toString())]),
  );

  return {
    from,
    to,
    properties: properties.map((property) => {
      const here = ({ propertyId }: { propertyId: unknown }) =>
        property._id.equals(String(propertyId));
      const paid = payments.filter(here);
      return {
        id: property.id as string,
        name: property.name,
        ...summarize(paid),
        /** Bills due up to the last day that are not paid yet at this moment. */
        outstanding: add(openCharges.filter(here), (c: ChargeDocument) => c.amount - c.amountPaid),
        repairs: add(repairs.filter(here), ({ cost }) => cost ?? 0),
        payments: paid
          .filter((payment) => withoutDeposit(payment) > 0)
          .sort((a, b) => paidAt(a).getTime() - paidAt(b).getTime())
          .map((payment) => ({
            id: payment.id as string,
            paidAt: paidAt(payment),
            doorNumber: doors.get(payment.unitId.toString()) ?? null,
            tenantName: tenants.get(payment.tenancyId.toString()) ?? null,
            mpesaReceipt: payment.mpesaReceipt ?? null,
            amount: withoutDeposit(payment),
          })),
      };
    }),
  };
}
