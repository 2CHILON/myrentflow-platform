import mongoose from 'mongoose';
import { AppError } from '../../errors/app-error.js';
import { isDuplicateKey } from '../../lib/duplicate-key.js';
import type { Scope } from '../access/scope.js';
import { scopedRepository } from '../access/scoped-repository.js';
import { nextDueDate, toPeriod } from '../billing/bill-calculator.js';
import { ChargeModel, toChargeView } from '../billing/charge.model.js';
import { settleBills } from '../payments/allocation.js';
import { PropertyModel } from '../properties/property.model.js';
import { UnitModel } from '../properties/unit.model.js';
import { TenancyModel } from '../tenancies/tenancy.model.js';
import { dueDayOf } from '../tenancies/terms.js';
import type { RecordReadingInput } from './meter.schemas.js';
import {
  METER_TYPES,
  ReadingModel,
  toReadingView,
  type MeterType,
  type ReadingDocument,
} from './reading.model.js';

const units = (scope: Scope) => scopedRepository(UnitModel, scope, { property: 'propertyId' });
const properties = (scope: Scope) => scopedRepository(PropertyModel, scope, { property: '_id' });
const readings = (scope: Scope) =>
  scopedRepository(ReadingModel, scope, { property: 'propertyId' });

/** Two decimals, so that 10.3 - 10.1 is 0.2 and not 0.20000000000000107. */
const twoDecimals = (value: number) => Math.round(value * 100) / 100;

const latest = (unitId: mongoose.Types.ObjectId, type: MeterType) =>
  ReadingModel.findOne({ unitId, type, voidedAt: null }).sort({ readAt: -1, _id: -1 });

/**
 * Two people reading the same meter at once would both compare with the same
 * old reading. Writing to the unit first makes MongoDB handle them in turn.
 */
const lockMeters = (unitId: mongoose.Types.ObjectId, session: mongoose.ClientSession) =>
  UnitModel.updateOne({ _id: unitId }, { $inc: { meterVersion: 1 } }, { session });

/**
 * Saves a reading and bills the units used since the one before.
 *
 * A reading is only a starting point, without a bill, when it is the first one,
 * when the meter was replaced, or when the reading before it was taken before
 * the current tenant moved in: nobody pays for what someone else used.
 */
export async function recordReading(scope: Scope, unitId: string, input: RecordReadingInput) {
  const unit = await units(scope).getById(unitId);
  const property = await properties(scope).getById(unit.propertyId.toString());
  const now = new Date();
  const readAt = input.readAt ? new Date(input.readAt) : new Date(now.toISOString().slice(0, 10));
  if (readAt > now) throw AppError.badRequest('The reading date is in the future');

  try {
    return await mongoose.connection.transaction(async (session) => {
      await lockMeters(unit._id, session);
      const previous = await latest(unit._id, input.type).session(session);
      if (previous && readAt < previous.readAt) {
        throw AppError.badRequest('There is already a later reading of this meter');
      }
      if (previous && input.value < previous.value && !input.meterReplaced) {
        throw AppError.badRequest(
          `The last reading was ${previous.value}, so this one cannot be lower. If the meter was replaced, say so`,
        );
      }

      const compare = previous && !input.meterReplaced ? previous : null;
      const usage = compare ? twoDecimals(input.value - compare.value) : null;
      const [reading] = await ReadingModel.create(
        [
          {
            organizationId: unit.organizationId,
            propertyId: unit.propertyId,
            unitId: unit._id,
            type: input.type,
            value: input.value,
            readAt,
            usage,
            recordedBy: scope.userId,
          },
        ],
        { session },
      );

      const rate = property.utilities[`${input.type}Rate`];
      const amount = Math.round((usage ?? 0) * rate);
      const tenancy = await TenancyModel.findOne({
        unitId: unit._id,
        status: { $in: ['active', 'notice_given'] },
      }).session(session);

      if (compare && tenancy && compare.readAt >= tenancy.startDate && amount > 0) {
        const [charge] = await ChargeModel.create(
          [
            {
              organizationId: unit.organizationId,
              propertyId: unit.propertyId,
              unitId: unit._id,
              tenancyId: tenancy._id,
              type: input.type,
              period: toPeriod(readAt),
              amount,
              dueDate: nextDueDate(dueDayOf(tenancy.terms, property), now),
              meter: { previous: compare.value, current: input.value, usage: usage ?? 0, rate },
            },
          ],
          { session },
        );
        reading!.chargeId = charge!._id;
        await reading!.save({ session });
        await settleBills(tenancy._id, session); // use any credit straight away
      }
      return toReadingView(reading!);
    });
  } catch (error) {
    if (isDuplicateKey(error)) {
      throw AppError.conflict(`This unit's ${input.type} is already billed for that month`);
    }
    throw error;
  }
}

/** Takes back the latest reading and its bill, as long as nothing was paid on it. */
export async function voidReading(scope: Scope, readingId: string, reason: string) {
  const { _id, unitId, type } = await readings(scope).getById(readingId);

  return mongoose.connection.transaction(async (session) => {
    await lockMeters(unitId, session);
    const current = await latest(unitId, type).session(session);
    if (!current?._id.equals(_id)) {
      throw AppError.conflict('Only the latest reading of a meter can be voided');
    }
    if (current.chargeId) {
      const removed = await ChargeModel.deleteOne(
        { _id: current.chargeId, amountPaid: 0 },
        { session },
      );
      if (removed.deletedCount === 0) {
        throw AppError.conflict('The bill from this reading is already paid, fully or in part');
      }
    }
    current.set({ voidedAt: new Date(), voidedBy: scope.userId, voidReason: reason });
    await current.save({ session });
    return toReadingView(current);
  });
}

/** Every reading of one unit, newest first, voided ones included. */
export async function listReadings(scope: Scope, unitId: string) {
  const unit = await units(scope).getById(unitId);
  const list = await readings(scope)
    .find({ unitId: unit._id })
    .sort({ readAt: -1, _id: -1 })
    .limit(200);
  return list.map(toReadingView);
}

/**
 * A tenant's own meters. Readings belong to the unit, so only those between the
 * tenant's first and last day are shown: not what others used before or after.
 * Voided readings and who took them are left out.
 */
export async function getMyMeters(scope: Scope) {
  if (scope.tenancyId === undefined) throw AppError.notFound('This membership is not a tenancy');
  const tenancy = await scopedRepository(TenancyModel, scope, {
    property: 'propertyId',
    tenancy: '_id',
  }).getById(scope.tenancyId);
  const { unitId, startDate, moveOutDate } = tenancy;
  const [property, readingList, charges] = await Promise.all([
    PropertyModel.findById(tenancy.propertyId),
    ReadingModel.find({
      unitId,
      voidedAt: null,
      readAt: { $gte: startDate, ...(moveOutDate ? { $lte: moveOutDate } : {}) },
    }).sort({ readAt: -1, _id: -1 }),
    ChargeModel.find({ tenancyId: tenancy._id, type: { $in: METER_TYPES } }),
  ]);
  const billOf = new Map(charges.map((charge) => [charge.id as string, toChargeView(charge)]));

  const meter = (type: MeterType) => {
    const own = readingList.filter((reading) => reading.type === type);
    return {
      /** Today's price is live property data, which former tenants do not see. */
      price: scope.role === 'tenant' ? (property?.utilities[`${type}Rate`] ?? 0) : null,
      readings: own.map(({ id, value, readAt, usage, chargeId }, index) => ({
        id: id as string,
        value,
        readAt,
        // The oldest one counts from a reading before this tenant's time.
        usage: index === own.length - 1 ? null : (usage ?? null),
        bill: (chargeId && billOf.get(chargeId.toString())) ?? null,
      })),
    };
  };
  return { water: meter('water'), electricity: meter('electricity') };
}

/** The meters of a property: its prices, and the latest readings of each unit. */
export async function getMeters(scope: Scope, propertyId: string) {
  const property = await properties(scope).getById(propertyId);
  const [unitList, readingList] = await Promise.all([
    units(scope).find({ propertyId: property._id }).sort({ floor: 1, position: 1 }),
    readings(scope).find({ propertyId: property._id, voidedAt: null }).sort({ readAt: 1, _id: 1 }),
  ]);

  // Oldest first, so the last one written for each meter is the latest.
  const latestOf = new Map<string, ReadingDocument>();
  for (const reading of readingList) {
    latestOf.set(`${reading.unitId.toString()}:${reading.type}`, reading);
  }
  const view = (unitId: string, type: MeterType) => {
    const reading = latestOf.get(`${unitId}:${type}`);
    return reading ? toReadingView(reading) : null;
  };

  return {
    utilities: property.utilities,
    units: unitList.map((unit) => ({
      id: unit.id as string,
      doorNumber: unit.doorNumber,
      water: view(unit.id as string, 'water'),
      electricity: view(unit.id as string, 'electricity'),
    })),
  };
}
