import { isValidObjectId, type Model, type UpdateQuery } from 'mongoose';
import { AppError } from '../../errors/app-error.js';
import type { Scope } from './scope.js';

/**
 * The ONLY way feature code should read or write tenant data (ADR-0003).
 *
 * Every query is combined with the caller's scope using `$and`, so a filter
 * sent by the client can narrow results but can never widen them: even
 * `{ organizationId: <someone else's> }` just matches nothing.
 *
 * Writes get their scope fields from the server, and updates may not move a
 * record to another organization, property or tenancy.
 */

type Filter = Record<string, unknown>;

export interface ScopedFields {
  /** Field holding the property id: 'propertyId', or '_id' for the properties collection. Omit for organization-wide records. */
  property?: string;
  /** Field holding the tenancy id: 'tenancyId', or '_id' for the tenancies collection. Omit if tenants never see this collection. */
  tenancy?: string;
}

const SCOPE_KEYS = ['organizationId', 'propertyId', 'tenancyId'];
const MATCH_NOTHING: Filter = { _id: { $in: [] } };

export function scopeFilter(scope: Scope, fields: ScopedFields): Filter {
  const filter: Filter = { organizationId: scope.organizationId };

  if (scope.tenancyId !== undefined) {
    // Tenants: only records of their own tenancy. Collections without a tenancy
    // field are simply out of reach.
    if (!fields.tenancy) return MATCH_NOTHING;
    filter[fields.tenancy] = scope.tenancyId;
    return filter;
  }

  if (scope.propertyIds !== 'all') {
    // Caretakers and landlords: only their properties. Organization-wide
    // collections (no property field) are reserved for property managers.
    if (!fields.property) return MATCH_NOTHING;
    filter[fields.property] = { $in: scope.propertyIds };
  }

  return filter;
}

function touchesScope(update: UpdateQuery<unknown>): boolean {
  const sections = [update, ...Object.values(update).filter((v) => v && typeof v === 'object')];
  return sections.some((section) =>
    Object.keys(section as object).some((key) => SCOPE_KEYS.includes(key)),
  );
}

export function scopedRepository<T>(model: Model<T>, scope: Scope, fields: ScopedFields = {}) {
  const within = (filter: Filter = {}) => ({ $and: [filter, scopeFilter(scope, fields)] });

  return {
    find(filter?: Filter) {
      return model.find(within(filter) as never);
    },

    findOne(filter?: Filter) {
      return model.findOne(within(filter) as never);
    },

    /** null for malformed ids and for records outside the scope. */
    async findById(id: string) {
      if (!isValidObjectId(id)) return null;
      return model.findOne(within({ _id: id }) as never);
    },

    /** Like findById, but answers 404 (never 403) so other tenants' records stay invisible. */
    async getById(id: string) {
      const doc = await this.findById(id);
      if (!doc) throw AppError.notFound();
      return doc;
    },

    countDocuments(filter?: Filter) {
      return model.countDocuments(within(filter) as never);
    },

    async create(data: Filter) {
      const stamped: Filter = { ...data, organizationId: scope.organizationId };

      if (scope.tenancyId !== undefined) {
        if (!fields.tenancy || fields.tenancy === '_id') throw AppError.forbidden();
        stamped[fields.tenancy] = scope.tenancyId;
      } else if (scope.propertyIds !== 'all' && fields.property && fields.property !== '_id') {
        const propertyId = String(data[fields.property] ?? '');
        if (!scope.propertyIds.includes(propertyId)) throw AppError.notFound('Property not found');
      } else if (scope.propertyIds !== 'all') {
        throw AppError.forbidden();
      }

      return model.create(stamped as never);
    },

    async updateOne(filter: Filter, update: UpdateQuery<T>) {
      if (touchesScope(update as UpdateQuery<unknown>)) {
        throw AppError.badRequest('Organization, property and tenancy cannot be changed');
      }
      return model.updateOne(within(filter) as never, update);
    },

    deleteOne(filter: Filter) {
      return model.deleteOne(within(filter) as never);
    },
  };
}

export type ScopedRepository<T> = ReturnType<typeof scopedRepository<T>>;
