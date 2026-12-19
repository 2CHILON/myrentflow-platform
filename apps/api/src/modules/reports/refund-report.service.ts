import type { Scope } from '../access/scope.js';
import { scopedRepository } from '../access/scoped-repository.js';
import { MoveOutModel, type MoveOutDocument } from '../move-outs/move-out.model.js';
import { PropertyModel } from '../properties/property.model.js';
import { UnitModel } from '../properties/unit.model.js';
import { TenancyModel } from '../tenancies/tenancy.model.js';
import { UserModel } from '../users/user.model.js';

/** Where the deposits went: kept for bills and damage, or paid back. */
function summarize(list: MoveOutDocument[]) {
  const total = (pick: (moveOut: MoveOutDocument) => number | undefined) =>
    list.reduce((sum, moveOut) => sum + (pick(moveOut) ?? 0), 0);
  return {
    moveOuts: list.length,
    deposits: total((m) => m.depositHeld),
    usedForBills: total((m) => m.settlement?.billsPaid),
    deductions: total((m) => m.settlement?.deductions),
    refunded: total((m) => m.settlement?.refund),
  };
}

/** Settled move-outs, for one month (by the day they were completed) or since the beginning. */
export async function getRefundReport(scope: Scope, period?: string) {
  const filter: Record<string, unknown> = { status: 'completed' };
  if (period) {
    const start = new Date(`${period}-01T00:00:00Z`);
    const end = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 1));
    filter.completedAt = { $gte: start, $lt: end };
  }
  const [properties, list] = await Promise.all([
    scopedRepository(PropertyModel, scope, { property: '_id' }).find().sort({ name: 1 }),
    scopedRepository(MoveOutModel, scope, { property: 'propertyId' })
      .find(filter)
      .sort({ completedAt: -1 }),
  ]);
  const [units, tenancies] = await Promise.all([
    UnitModel.find({ _id: { $in: list.map((m) => m.unitId) } }),
    TenancyModel.find({ _id: { $in: list.map((m) => m.tenancyId) } }),
  ]);
  const users = await UserModel.find({ _id: { $in: tenancies.map((t) => t.tenantUserId) } });
  const tenantOf = (moveOut: MoveOutDocument) => {
    const tenancy = tenancies.find((t) => t._id.equals(moveOut.tenancyId));
    return users.find((user) => tenancy?.tenantUserId.equals(user._id))?.name ?? null;
  };

  return {
    period: period ?? null,
    totals: summarize(list),
    properties: properties.map((property) => ({
      id: property.id as string,
      name: property.name,
      ...summarize(list.filter((moveOut) => moveOut.propertyId.equals(property._id))),
    })),
    refunds: list.map((moveOut) => ({
      moveOutId: moveOut.id as string,
      propertyId: moveOut.propertyId.toString(),
      doorNumber: units.find((unit) => unit._id.equals(moveOut.unitId))?.doorNumber ?? null,
      tenantName: tenantOf(moveOut),
      deposit: moveOut.depositHeld,
      deductions: moveOut.deductions.map(({ reason, amount }) => ({ reason, amount })),
      refunded: moveOut.settlement?.refund ?? 0,
      method: moveOut.refund?.method ?? null,
      transactionCode: moveOut.refund?.code ?? null,
      paidOn: moveOut.refund?.paidOn ?? null,
      recordedBy: moveOut.completedByName ?? null,
      completedAt: moveOut.completedAt ?? null,
    })),
  };
}
