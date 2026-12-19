import type { Scope } from '../access/scope.js';
import { scopedRepository } from '../access/scoped-repository.js';
import { PropertyModel } from '../properties/property.model.js';
import { RepairModel, type RepairDocument } from '../repairs/repair.model.js';

const summarize = (repairs: RepairDocument[]) => ({
  repairs: repairs.length,
  cost: repairs.reduce((sum, repair) => sum + (repair.cost ?? 0), 0),
});

/**
 * What finished repairs cost, per property and in total; for one month (by the
 * day they were closed) or since the beginning. Deleted repairs count too,
 * because the money was spent.
 */
export async function getRepairReport(scope: Scope, period?: string) {
  const closed: Record<string, unknown> = { status: 'closed' };
  if (period) {
    const start = new Date(`${period}-01T00:00:00Z`);
    const end = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 1));
    closed.closedAt = { $gte: start, $lt: end };
  }
  const [properties, repairs] = await Promise.all([
    scopedRepository(PropertyModel, scope, { property: '_id' }).find().sort({ name: 1 }),
    scopedRepository(RepairModel, scope, { property: 'propertyId' }).find(closed),
  ]);
  return {
    period: period ?? null,
    totals: summarize(repairs),
    properties: properties.map((property) => ({
      id: property.id as string,
      name: property.name,
      ...summarize(repairs.filter((repair) => repair.propertyId.equals(property._id))),
    })),
  };
}
