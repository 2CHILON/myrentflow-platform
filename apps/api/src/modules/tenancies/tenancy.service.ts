import { AppError } from '../../errors/app-error.js';
import type { Scope } from '../access/scope.js';
import { scopedRepository } from '../access/scoped-repository.js';
import { getFirstPayment } from '../billing/billing.service.js';
import { PropertyModel } from '../properties/property.model.js';
import { UnitModel } from '../properties/unit.model.js';
import { UserModel } from '../users/user.model.js';
import { photoViews } from '../photos/photos.js';
import { dueDayOf } from './terms.js';
import { TenancyModel, type TenancyDocument } from './tenancy.model.js';
import type { UpdateTermsInput } from './tenancy.schemas.js';

const tenancies = (scope: Scope) =>
  scopedRepository(TenancyModel, scope, { property: 'propertyId', tenancy: '_id' });

export function toTenancyView(tenancy: TenancyDocument) {
  return {
    id: tenancy.id as string,
    propertyId: tenancy.propertyId.toString(),
    unitId: tenancy.unitId.toString(),
    startDate: tenancy.startDate,
    terms: tenancy.terms,
    status: tenancy.status,
    moveOutDate: tenancy.moveOutDate ?? null,
    vacatedAt: tenancy.vacatedAt ?? null,
  };
}

/** Staff view: who lives where, within the caller's properties. */
export async function listTenancies(scope: Scope) {
  const list = await tenancies(scope).find().sort({ createdAt: -1 });
  const [unitList, users] = await Promise.all([
    UnitModel.find({ _id: { $in: list.map((t) => t.unitId) } }),
    UserModel.find({ _id: { $in: list.map((t) => t.tenantUserId) } }),
  ]);
  const doorOf = new Map(unitList.map((unit) => [unit.id as string, unit.doorNumber]));
  const userOf = new Map(users.map((user) => [user.id as string, user]));

  return list.map((tenancy) => {
    const tenant = userOf.get(tenancy.tenantUserId.toString());
    return {
      ...toTenancyView(tenancy),
      doorNumber: doorOf.get(tenancy.unitId.toString()) ?? null,
      tenant: tenant
        ? {
            name: tenant.name,
            email: tenant.status === 'active' ? tenant.email : null,
            phone: tenant.phone ?? null,
          }
        : null,
    };
  });
}

/**
 * The tenant's "My home". Property and unit are read by the ids on their own
 * tenancy, and only the fields below leave the server. Former tenants keep
 * their record but get no images of the house.
 */
export async function getMyHome(scope: Scope) {
  if (scope.tenancyId === undefined) throw AppError.notFound('This membership is not a tenancy');
  const tenancy = await tenancies(scope).getById(scope.tenancyId);
  const [property, unit] = await Promise.all([
    PropertyModel.findById(tenancy.propertyId),
    UnitModel.findById(tenancy.unitId),
  ]);

  return {
    tenancy: toTenancyView(tenancy),
    property: {
      name: property?.name ?? null,
      location: property?.location ?? null,
      noticeDays: property?.noticeDays ?? null,
    },
    /** This tenant's own day of the month. */
    rentDueDay: property ? dueDayOf(tenancy.terms, property) : null,
    /** Deposit, first month and one-off fees, until they are paid. */
    firstPayment: await getFirstPayment(tenancy),
    unit: { doorNumber: unit?.doorNumber ?? null, floor: unit?.floor ?? null },
    images: scope.role === 'tenant' ? await photoViews(property?.images ?? [], scope.userId) : [],
  };
}

/** Changes what a sitting tenant pays. The unit's advertised rent is not touched. */
export async function updateTerms(scope: Scope, tenancyId: string, input: UpdateTermsInput) {
  const tenancy = await tenancies(scope).getById(tenancyId);
  if (tenancy.status !== 'active' && tenancy.status !== 'notice_given') {
    throw AppError.conflict('This tenancy has ended');
  }
  for (const [field, value] of Object.entries(input)) {
    if (value !== undefined) tenancy.set(`terms.${field}`, value);
  }
  await tenancy.save();
  return tenancy;
}
