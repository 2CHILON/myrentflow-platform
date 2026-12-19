import type { Scope } from '../access/scope.js';
import { scopedRepository } from '../access/scoped-repository.js';
import { PropertyModel } from '../properties/property.model.js';
import { UnitModel } from '../properties/unit.model.js';
import { TenancyModel } from '../tenancies/tenancy.model.js';
import { tenantGrowth, tenantsAt, type Stay } from './tenant-growth.js';

export interface OccupancyQuery {
  months: number;
  propertyId?: string | undefined;
}

/** `soonEmpty` units are still lived in, so they are part of `filled` too. */
function summarize(units: { status: string }[], stays: Stay[], now: Date) {
  const count = (status: string) => units.filter((unit) => unit.status === status).length;
  const vacant = count('vacant');
  const filled = units.length - vacant;
  return {
    units: units.length,
    filled,
    vacant,
    soonEmpty: count('notice_given'),
    occupancyPercent: units.length === 0 ? 0 : Math.round((filled / units.length) * 100),
    tenants: tenantsAt(stays, now),
  };
}

/** Occupancy of every property the caller can reach, or of one of them. */
export async function getOccupancy(scope: Scope, { months, propertyId }: OccupancyQuery) {
  const propertyRepo = scopedRepository(PropertyModel, scope, { property: '_id' });
  const unitRepo = scopedRepository(UnitModel, scope, { property: 'propertyId' });
  const tenancyRepo = scopedRepository(TenancyModel, scope, { property: 'propertyId' });

  const properties = propertyId
    ? [await propertyRepo.getById(propertyId)]
    : await propertyRepo.find().sort({ name: 1 });
  const inProperties = { propertyId: { $in: properties.map((property) => property._id) } };
  const [units, tenancies] = await Promise.all([
    unitRepo.find(inProperties).select('propertyId status'),
    tenancyRepo.find(inProperties).select('propertyId startDate vacatedAt'),
  ]);

  const now = new Date();
  const ofProperty = <T extends { propertyId: { toString(): string } }>(list: T[], id: string) =>
    list.filter((item) => item.propertyId.toString() === id);

  return {
    totals: summarize(units, tenancies, now),
    properties: properties.map((property) => {
      const id = property.id as string;
      return {
        id,
        name: property.name,
        location: property.location,
        ...summarize(ofProperty(units, id), ofProperty(tenancies, id), now),
      };
    }),
    growth: tenantGrowth(tenancies, months, now),
  };
}
