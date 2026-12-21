import { PHOTO_LIMITS } from '@myrentflow/shared';
import mongoose from 'mongoose';
import { AppError } from '../../errors/app-error.js';
import { isDuplicateKey } from '../../lib/duplicate-key.js';
import { photoStore } from '../../lib/photo-store.js';
import type { Scope } from '../access/scope.js';
import {
  hasRoom,
  keepPhoto,
  photoViews,
  refuseWhenFull,
  type KeepPhotoInput,
} from '../photos/photos.js';
import { scopedRepository } from '../access/scoped-repository.js';
import { generateDoorNumbers } from './door-numbers.js';
import { PropertyModel, type PropertyDocument } from './property.model.js';
import type {
  CreatePropertyInput,
  CreateUnitInput,
  UpdatePropertyInput,
  UpdateUnitInput,
} from './property.schemas.js';
import { toUnitView, UnitModel } from './unit.model.js';

const properties = (scope: Scope) => scopedRepository(PropertyModel, scope, { property: '_id' });
const units = (scope: Scope) => scopedRepository(UnitModel, scope, { property: 'propertyId' });

const doorNumberTaken = () =>
  AppError.conflict('Another unit in this property already has that door number');

export async function toPropertyView(property: PropertyDocument, userId?: string) {
  return {
    id: property.id as string,
    name: property.name,
    location: property.location,
    building: property.building,
    defaults: property.defaults,
    rentDueDay: property.rentDueDay,
    noticeDays: property.noticeDays,
    utilities: property.utilities,
    images: await photoViews(property.images, userId),
  };
}

/**
 * Creates a property and all of its units in one transaction: either the whole
 * building exists, or nothing does. Only reachable with `property:manage`,
 * which only organization-wide roles hold.
 */
export async function createProperty(scope: Scope, input: CreatePropertyInput) {
  if (scope.propertyIds !== 'all') throw AppError.forbidden();

  const doors = generateDoorNumbers({
    ...input.building,
    template: input.numbering?.template,
    floorLabels: input.numbering?.floorLabels,
  });

  const session = await mongoose.startSession();
  try {
    return await session.withTransaction(async () => {
      const [property] = await PropertyModel.create(
        [
          {
            organizationId: scope.organizationId, // from the server, never the client
            name: input.name,
            location: input.location,
            building: input.building,
            defaults: input.defaults,
            rentDueDay: input.rentDueDay,
            noticeDays: input.noticeDays,
            utilities: input.utilities,
          },
        ],
        { session },
      );
      await UnitModel.insertMany(
        doors.map((door) => ({
          ...door,
          organizationId: scope.organizationId,
          propertyId: property!._id,
        })),
        { session },
      );
      return { property: property!, unitCount: doors.length };
    });
  } finally {
    await session.endSession();
  }
}

export function listProperties(scope: Scope) {
  return properties(scope).find().sort({ name: 1 });
}

export function getProperty(scope: Scope, propertyId: string) {
  return properties(scope).getById(propertyId);
}

export async function updateProperty(scope: Scope, propertyId: string, input: UpdatePropertyInput) {
  const property = await getProperty(scope, propertyId);

  if (input.name !== undefined) property.name = input.name;
  if (input.location !== undefined) property.set('location', input.location);
  if (input.rentDueDay !== undefined) property.rentDueDay = input.rentDueDay;
  if (input.noticeDays !== undefined) property.noticeDays = input.noticeDays;
  if (input.defaults !== undefined) {
    // Changing a default re-prices every unit that has no amount of its own.
    for (const [field, value] of Object.entries(input.defaults)) {
      if (value !== undefined) property.set(`defaults.${field}`, value);
    }
  }
  for (const [field, value] of Object.entries(input.utilities ?? {})) {
    if (value !== undefined) property.set(`utilities.${field}`, value);
  }

  await property.save();
  return property;
}

export async function listUnits(scope: Scope, propertyId: string) {
  const property = await getProperty(scope, propertyId);
  const list = await units(scope)
    .find({ propertyId: property._id })
    .sort({ floor: 1, position: 1 });
  return list.map((unit) => toUnitView(unit, property));
}

export async function addUnit(scope: Scope, propertyId: string, input: CreateUnitInput) {
  const property = await getProperty(scope, propertyId);
  try {
    const unit = await units(scope).create({ ...input, propertyId: property.id as string });
    return toUnitView(unit, property);
  } catch (error) {
    if (isDuplicateKey(error)) throw doorNumberTaken();
    throw error;
  }
}

async function getUnitWithProperty(scope: Scope, unitId: string) {
  const unit = await units(scope).getById(unitId);
  const property = await getProperty(scope, unit.propertyId.toString());
  return { unit, property };
}

/** Rename a unit or change its own amounts (`null` returns to the property default). */
export async function updateUnit(scope: Scope, unitId: string, input: UpdateUnitInput) {
  const { unit, property } = await getUnitWithProperty(scope, unitId);
  unit.set(input);
  try {
    await unit.save();
  } catch (error) {
    if (isDuplicateKey(error)) throw doorNumberTaken();
    throw error;
  }
  return toUnitView(unit, property);
}

export async function deleteUnit(scope: Scope, unitId: string) {
  const { unit } = await getUnitWithProperty(scope, unitId);
  if (unit.status !== 'vacant') {
    throw AppError.conflict('Only a vacant unit can be removed');
  }
  await units(scope).deleteOne({ _id: unit._id });
}

// --- Photos ---

const limit = PHOTO_LIMITS.property;

export async function startPropertyUpload(scope: Scope, propertyId: string) {
  const property = await getProperty(scope, propertyId);
  refuseWhenFull(property.images, limit);
  return photoStore.uploadForm();
}

export async function keepPropertyPhoto(scope: Scope, propertyId: string, input: KeepPhotoInput) {
  const property = await getProperty(scope, propertyId);
  refuseWhenFull(property.images, limit);
  const owner = { organizationId: scope.organizationId, userId: scope.userId, limit };
  return keepPhoto(input, owner, (photo) =>
    PropertyModel.updateOne({ _id: property._id, ...hasRoom(limit) }, { $push: { images: photo } }),
  );
}

export async function deletePropertyPhoto(scope: Scope, propertyId: string, photoId: string) {
  const property = await getProperty(scope, propertyId);
  const photo = property.images.find(({ _id }) => _id.toString() === photoId);
  if (!photo) throw AppError.notFound();
  await PropertyModel.updateOne({ _id: property._id }, { $pull: { images: { _id: photo._id } } });
  await photoStore.remove(photo.key);
}
