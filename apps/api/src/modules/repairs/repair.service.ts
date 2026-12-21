import { hasPermission, PHOTO_LIMITS } from '@myrentflow/shared';
import type { UpdateQuery } from 'mongoose';
import { AppError } from '../../errors/app-error.js';
import { photoStore } from '../../lib/photo-store.js';
import type { Scope } from '../access/scope.js';
import { scopedRepository } from '../access/scoped-repository.js';
import {
  hasRoom,
  keepPhoto,
  photoViews,
  refuseWhenFull,
  type KeepPhotoInput,
} from '../photos/photos.js';
import { PropertyModel } from '../properties/property.model.js';
import { UnitModel } from '../properties/unit.model.js';
import { TenancyModel } from '../tenancies/tenancy.model.js';
import { UserModel } from '../users/user.model.js';
import { RepairCommentModel, toCommentView } from './repair-comment.model.js';
import { notifyAboutRepair } from './repair-notices.js';
import {
  needsApproval,
  RepairModel,
  toRepairView,
  type Repair,
  type RepairDocument,
} from './repair.model.js';
import type { CloseRepairInput, CreateRepairInput, ListRepairsQuery } from './repair.schemas.js';

const fields = { property: 'propertyId', tenancy: 'tenancyId' };
const repairs = (scope: Scope) => scopedRepository(RepairModel, scope, fields);
const comments = (scope: Scope) => scopedRepository(RepairCommentModel, scope, fields);

const isStaff = (scope: Scope) => hasPermission(scope.role, 'repair:update');

/** Staff, and the tenant who reported it. The limits are checked when adding. */
const mayAddPhoto = (scope: Scope, repair: RepairDocument) =>
  isStaff(scope) ||
  (repair.reportedBy.equals(scope.userId) && hasPermission(scope.role, 'repair:create'));

const view = async (scope: Scope, repair: RepairDocument) => ({
  ...toRepairView(repair, scope.tenancyId === undefined),
  images: await photoViews(repair.images, scope.userId),
  mayAddPhotos: mayAddPhoto(scope, repair),
});

/** A deleted repair answers 404, as if it never existed. */
async function getVisible(scope: Scope, repairId: string) {
  const repair = await repairs(scope).getById(repairId);
  if (repair.deletedAt) throw AppError.notFound();
  return repair;
}

async function getActor(scope: Scope) {
  const user = await UserModel.findById(scope.userId);
  if (!user) throw AppError.unauthorized();
  return user;
}

/**
 * Saves a change only if the repair is still as we read it. If someone else
 * changed it in the meantime, nothing is written and the person looks again.
 */
async function change(repair: RepairDocument, update: UpdateQuery<Repair>) {
  const { _id, status, estimatedCost, approvedCost } = repair;
  const updated = await RepairModel.findOneAndUpdate(
    { _id, status, estimatedCost: estimatedCost ?? null, approvedCost, deletedAt: null },
    update,
    { returnDocument: 'after' },
  );
  if (!updated) throw AppError.conflict('Someone just changed this repair; look at it again');
  return updated;
}

function refuseClosed(repair: RepairDocument) {
  if (repair.status === 'closed') throw AppError.conflict('This repair is already closed');
}

/** Where the repair is. Tenants can only report their own home. */
async function placeOf(scope: Scope, input: CreateRepairInput) {
  if (scope.tenancyId !== undefined) {
    const tenancy = await scopedRepository(TenancyModel, scope, { tenancy: '_id' }).getById(
      scope.tenancyId,
    );
    return { propertyId: tenancy.propertyId, unitId: tenancy.unitId, tenancyId: tenancy._id };
  }
  if (input.unitId) {
    const unit = await scopedRepository(UnitModel, scope, { property: 'propertyId' }).getById(
      input.unitId,
    );
    // Whoever lives there now sees the repair too.
    const tenancy = await TenancyModel.findOne({
      unitId: unit._id,
      status: { $in: ['active', 'notice_given'] },
    });
    return { propertyId: unit.propertyId, unitId: unit._id, tenancyId: tenancy?._id ?? null };
  }
  if (!input.propertyId) throw AppError.badRequest('Say which unit or property needs the repair');
  const property = await scopedRepository(PropertyModel, scope, { property: '_id' }).getById(
    input.propertyId,
  );
  return { propertyId: property._id, unitId: null, tenancyId: null };
}

export async function createRepair(scope: Scope, input: CreateRepairInput) {
  const [place, actor] = await Promise.all([placeOf(scope, input), getActor(scope)]);
  const repair = await RepairModel.create({
    organizationId: scope.organizationId,
    ...place, // found within the scope above
    title: input.title,
    description: input.description,
    reportedBy: actor._id,
    reportedByName: actor.name,
  });
  await notifyAboutRepair(repair, {
    actor,
    event: 'New repair',
    text: `${actor.name} reported: ${input.description}`,
  });
  return view(scope, repair);
}

export async function listRepairs(scope: Scope, { propertyId, status }: ListRepairsQuery) {
  const list = await repairs(scope)
    .find({
      deletedAt: null,
      ...(propertyId ? { propertyId } : {}),
      ...(status ? { status } : {}),
    })
    .sort({ createdAt: -1 })
    .limit(200);
  return Promise.all(list.map((repair) => view(scope, repair)));
}

export async function getRepair(scope: Scope, repairId: string) {
  const repair = await getVisible(scope, repairId);
  const thread = await comments(scope).find({ repairId: repair._id }).sort({ createdAt: 1 });
  return { ...(await view(scope, repair)), comments: thread.map(toCommentView) };
}

export async function addComment(scope: Scope, repairId: string, body: string) {
  const repair = await getVisible(scope, repairId);
  const actor = await getActor(scope);
  const { organizationId, propertyId, tenancyId } = repair;
  const comment = await RepairCommentModel.create({
    ...{ organizationId, propertyId, tenancyId },
    repairId: repair._id,
    authorUserId: actor._id,
    authorName: actor.name,
    body,
  });
  await notifyAboutRepair(repair, {
    actor,
    event: 'New comment',
    text: `${actor.name} wrote: ${body}`,
  });
  return toCommentView(comment);
}

/** Whoever may approve a cost does so by entering it; others ask for approval. */
export async function setEstimate(scope: Scope, repairId: string, estimatedCost: number) {
  const repair = await getVisible(scope, repairId);
  refuseClosed(repair);
  const actor = await getActor(scope);
  const updated = await change(repair, { estimatedCost });
  if (!needsApproval(updated)) return view(scope, updated);

  if (hasPermission(scope.role, 'repair:approve')) {
    return approveRepair(scope, repairId, estimatedCost);
  }
  await notifyAboutRepair(updated, {
    actor,
    event: 'Approval needed',
    text: `${actor.name} estimates ${estimatedCost}. Work starts after you approve it in MyRentFlow.`,
    onlyRoles: ['landlord', 'property_manager'],
  });
  return view(scope, updated);
}

export async function approveRepair(scope: Scope, repairId: string, amount: number) {
  const repair = await getVisible(scope, repairId);
  refuseClosed(repair);
  if (repair.estimatedCost !== amount) {
    throw AppError.conflict('The estimate has changed; look at it again');
  }
  if (!needsApproval(repair)) throw AppError.conflict('Nothing is waiting for approval');
  const actor = await getActor(scope);
  const updated = await change(repair, {
    approvedCost: amount,
    approvedBy: actor._id,
    approvedByName: actor.name,
    ...(repair.status === 'open' ? { status: 'approved' } : {}),
  });
  await notifyAboutRepair(updated, {
    actor,
    event: 'Repair approved',
    text: `${actor.name} approved this repair.`, // no amount: the tenant reads this too
  });
  return view(scope, updated);
}

export async function startRepair(scope: Scope, repairId: string) {
  const repair = await getVisible(scope, repairId);
  refuseClosed(repair);
  if (repair.status === 'in_progress') throw AppError.conflict('Work has already started');
  if (needsApproval(repair)) throw AppError.conflict('The landlord must approve the cost first');
  return view(scope, await change(repair, { status: 'in_progress' }));
}

export async function closeRepair(scope: Scope, repairId: string, input: CloseRepairInput) {
  const repair = await getVisible(scope, repairId);
  refuseClosed(repair);
  const actor = await getActor(scope);
  const overspent = input.cost > repair.approvedCost;
  if (overspent && !hasPermission(scope.role, 'repair:approve')) {
    throw AppError.conflict(
      `Only ${repair.approvedCost} is approved; update the estimate and ask for approval`,
    );
  }
  const updated = await change(repair, {
    status: 'closed',
    cost: input.cost,
    closedAt: new Date(),
    closedBy: actor._id,
    ...(input.resolution ? { resolution: input.resolution } : {}),
    // An approver who closes it with a higher cost approves that cost.
    ...(overspent
      ? { approvedCost: input.cost, approvedBy: actor._id, approvedByName: actor.name }
      : {}),
  });
  await notifyAboutRepair(updated, {
    actor,
    event: 'Repair closed',
    text: `${actor.name} closed this repair.${input.resolution ? ` ${input.resolution}` : ''}`,
  });
  return view(scope, updated);
}

/** Hides the repair everywhere except in the cost report. */
export async function deleteRepair(scope: Scope, repairId: string) {
  const repair = await getVisible(scope, repairId);
  await change(repair, { deletedAt: new Date(), deletedBy: scope.userId });
}

// --- Photos ---

/** Staff, and the tenant who reported it, while it is not closed. */
async function getForNewPhoto(scope: Scope, repairId: string) {
  const repair = await getVisible(scope, repairId);
  if (!mayAddPhoto(scope, repair)) throw AppError.forbidden();
  refuseClosed(repair);
  refuseWhenFull(repair.images, photoLimit);
  return repair;
}

const photoLimit = PHOTO_LIMITS.repair;

export async function startRepairUpload(scope: Scope, repairId: string) {
  await getForNewPhoto(scope, repairId);
  return photoStore.uploadForm();
}

export async function keepRepairPhoto(scope: Scope, repairId: string, input: KeepPhotoInput) {
  const repair = await getForNewPhoto(scope, repairId);
  const owner = { organizationId: scope.organizationId, userId: scope.userId, limit: photoLimit };
  return keepPhoto(input, owner, (photo) =>
    RepairModel.updateOne(
      { _id: repair._id, deletedAt: null, status: { $ne: 'closed' }, ...hasRoom(photoLimit) },
      { $push: { images: photo } },
    ),
  );
}

/** Staff, or whoever added the photo. */
export async function deleteRepairPhoto(scope: Scope, repairId: string, photoId: string) {
  const repair = await getVisible(scope, repairId);
  const photo = repair.images.find(({ _id }) => _id.toString() === photoId);
  if (!photo) throw AppError.notFound();
  if (!isStaff(scope) && !photo.uploadedBy?.equals(scope.userId)) throw AppError.forbidden();
  await RepairModel.updateOne({ _id: repair._id }, { $pull: { images: { _id: photo._id } } });
  await photoStore.remove(photo.key);
}
