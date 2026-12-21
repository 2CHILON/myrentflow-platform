import type { Scope } from '../access/scope.js';
import { scopedRepository } from '../access/scoped-repository.js';
import { ChargeModel, type ChargeDocument } from '../billing/charge.model.js';
import { PropertyModel } from '../properties/property.model.js';

/** Billed, and how much of exactly those bills has been paid so far. */
function sum(charges: ChargeDocument[]) {
  const expected = charges.reduce((total, charge) => total + charge.amount, 0);
  const collected = charges.reduce((total, charge) => total + charge.amountPaid, 0);
  return { expected, collected, outstanding: expected - collected };
}

/** Deposits stay apart: they are held for the tenant and may be paid back. */
function summarize(charges: ChargeDocument[]) {
  const ofType = (...types: string[]) => sum(charges.filter(({ type }) => types.includes(type)));
  return {
    rent: ofType('rent'),
    serviceCharge: ofType('service'),
    utilities: ofType('water', 'electricity', 'garbage'),
    /** Key fees, agency fees: paid once, with the first payment. */
    fees: ofType('fees'),
    total: sum(charges.filter(({ type }) => type !== 'deposit')),
    deposits: ofType('deposit'),
  };
}

/** Expected against collected for one month, per property and in total. */
export async function getRentReport(scope: Scope, period: string) {
  const [properties, charges] = await Promise.all([
    scopedRepository(PropertyModel, scope, { property: '_id' }).find().sort({ name: 1 }),
    scopedRepository(ChargeModel, scope, { property: 'propertyId' }).find({ period }),
  ]);
  return {
    period,
    totals: summarize(charges),
    properties: properties.map((property) => ({
      id: property.id as string,
      name: property.name,
      ...summarize(charges.filter((charge) => charge.propertyId.equals(property._id))),
    })),
  };
}
