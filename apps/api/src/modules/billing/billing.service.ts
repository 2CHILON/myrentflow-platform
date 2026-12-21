import mongoose, { type ClientSession } from 'mongoose';
import { AppError } from '../../errors/app-error.js';
import { logger } from '../../lib/logger.js';
import type { Scope } from '../access/scope.js';
import { scopedRepository } from '../access/scoped-repository.js';
import { settleBills } from '../payments/allocation.js';
import { PaymentModel } from '../payments/payment.model.js';
import { PropertyModel, type PropertyDocument } from '../properties/property.model.js';
import { UnitModel } from '../properties/unit.model.js';
import { TenancyModel, type TenancyDocument } from '../tenancies/tenancy.model.js';
import { UserModel } from '../users/user.model.js';
import { missingBills, movesIn, toPeriod } from './bill-calculator.js';
import {
  ChargeModel,
  isOverdue,
  toChargeView,
  type Charge,
  type ChargeDocument,
} from './charge.model.js';

/**
 * Creates the bills a tenancy is missing, then pays them from any credit. Safe
 * to repeat: each bill is an "insert only if absent" (upsert), and
 * `billedThrough` is saved last, so a run that stops halfway is simply finished
 * by the next one.
 */
export async function billTenancy(
  tenancy: TenancyDocument,
  property: PropertyDocument,
  now = new Date(),
  session?: ClientSession,
) {
  const options = session ? { session } : {};
  const { bills, billedThrough } = missingBills(
    tenancy,
    { rentDueDay: property.rentDueDay, garbageFee: property.utilities.garbageFee },
    now,
  );
  const { organizationId, propertyId, unitId, _id: tenancyId } = tenancy;

  if (bills.length > 0) {
    await ChargeModel.bulkWrite(
      bills.map(({ type, period, amount, dueDate, items }) => ({
        updateOne: {
          filter: { tenancyId, type, period },
          update: {
            $setOnInsert: {
              ...{ organizationId, propertyId, unitId, amount, amountPaid: 0, dueDate },
              ...(items ? { items } : {}),
            },
          },
          upsert: true,
        },
      })),
      options,
    );
  }
  if (session) await settleBills(tenancyId, session);
  else await mongoose.connection.transaction((own) => settleBills(tenancyId, own));
  await TenancyModel.updateOne({ _id: tenancyId }, { billedThrough }, options);
}

/**
 * Bills every current tenancy that has not been billed for this month yet. A
 * system job for all organizations, so it has no scope and no route calls it.
 * One failing tenancy is logged and does not stop the others.
 */
export async function runMonthlyBilling(now = new Date()) {
  const due = TenancyModel.find({
    status: { $in: ['active', 'notice_given'] },
    $or: [{ billedThrough: { $exists: false } }, { billedThrough: { $lt: toPeriod(now) } }],
  }).cursor();

  const result = { billed: 0, failed: 0 };
  for await (const tenancy of due) {
    try {
      const property = await PropertyModel.findById(tenancy.propertyId);
      if (!property) throw new Error('Tenancy without a property');
      await billTenancy(tenancy, property, now);
      result.billed += 1;
    } catch (error) {
      result.failed += 1;
      logger.error({ err: error, tenancyId: tenancy.id }, 'Billing a tenancy failed');
    }
  }
  return result;
}

const owed = (charge: ChargeDocument) => Math.max(0, charge.amount - charge.amountPaid);
const total = (charges: ChargeDocument[]) => charges.reduce((sum, c) => sum + owed(c), 0);

function summarize(charges: ChargeDocument[]) {
  return { owed: total(charges), overdue: total(charges.filter((charge) => isOverdue(charge))) };
}

const FIRST_PAYMENT: Charge['type'][] = ['deposit', 'rent', 'service', 'garbage', 'fees'];

/**
 * What a tenant who moved in new pays first: deposit, the first month and any
 * one-off fees, line by line. Null once it is paid, and for tenants who
 * already lived there before joining.
 */
export async function getFirstPayment(tenancy: TenancyDocument) {
  if (!movesIn(tenancy)) return null;
  const charges = await ChargeModel.find({
    tenancyId: tenancy._id,
    period: toPeriod(tenancy.startDate),
    type: { $in: FIRST_PAYMENT },
  });
  charges.sort((a, b) => FIRST_PAYMENT.indexOf(a.type) - FIRST_PAYMENT.indexOf(b.type));
  const owedNow = total(charges);
  if (charges.length === 0 || owedNow === 0) return null;
  return {
    dueDate: charges[0]!.dueDate,
    lines: charges.map(({ type, amount, amountPaid, items }) => ({
      type,
      amount,
      amountPaid,
      items: items ?? null,
    })),
    total: charges.reduce((sum, charge) => sum + charge.amount, 0),
    owed: owedNow,
  };
}

const chargesIn = (scope: Scope) =>
  scopedRepository(ChargeModel, scope, { property: 'propertyId', tenancy: 'tenancyId' });

/** All bills of one tenancy, newest first. */
export async function getBills(scope: Scope, tenancyId: string) {
  const tenancy = await scopedRepository(TenancyModel, scope, {
    property: 'propertyId',
    tenancy: '_id',
  }).getById(tenancyId);
  const charges = await chargesIn(scope)
    .find({ tenancyId: tenancy._id })
    .sort({ period: -1, type: 1 });
  const [withCredit, reported] = await Promise.all([
    PaymentModel.find({ tenancyId: tenancy._id, status: 'confirmed', unallocated: { $gt: 0 } }),
    PaymentModel.find({ tenancyId: tenancy._id, status: 'reported' }),
  ]);
  return {
    ...summarize(charges),
    credit: withCredit.reduce((sum, payment) => sum + payment.unallocated, 0),
    /** Reported by the tenant, not confirmed by staff yet. */
    awaitingConfirmation: reported.reduce((sum, payment) => sum + payment.amount, 0),
    charges: charges.map(toChargeView),
  };
}

export function getMyBills(scope: Scope) {
  if (scope.tenancyId === undefined) throw AppError.notFound('This membership is not a tenancy');
  return getBills(scope, scope.tenancyId);
}

/** Every tenancy that owes money, largest amount first. */
export async function listBalances(scope: Scope, propertyId?: string) {
  if (propertyId !== undefined) {
    await scopedRepository(PropertyModel, scope, { property: '_id' }).getById(propertyId);
  }
  const open = await chargesIn(scope).find({
    $expr: { $lt: ['$amountPaid', '$amount'] },
    ...(propertyId === undefined ? {} : { propertyId }),
  });

  const byTenancy = new Map<string, ChargeDocument[]>();
  for (const charge of open) {
    const id = charge.tenancyId.toString();
    byTenancy.set(id, [...(byTenancy.get(id) ?? []), charge]);
  }

  const tenancies = await TenancyModel.find({ _id: { $in: [...byTenancy.keys()] } });
  const [units, tenants] = await Promise.all([
    UnitModel.find({ _id: { $in: tenancies.map((t) => t.unitId) } }),
    UserModel.find({ _id: { $in: tenancies.map((t) => t.tenantUserId) } }),
  ]);
  const doorOf = new Map(units.map((unit) => [unit.id as string, unit.doorNumber]));
  const nameOf = new Map(tenants.map((tenant) => [tenant.id as string, tenant.name]));

  const balances = tenancies
    .map((tenancy) => ({
      tenancyId: tenancy.id as string,
      propertyId: tenancy.propertyId.toString(),
      doorNumber: doorOf.get(tenancy.unitId.toString()) ?? null,
      tenantName: nameOf.get(tenancy.tenantUserId.toString()) ?? null,
      ...summarize(byTenancy.get(tenancy.id as string) ?? []),
    }))
    .sort((a, b) => b.owed - a.owed);
  return { ...summarize(open), balances };
}
