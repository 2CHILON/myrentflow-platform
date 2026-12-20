import { hasPermission } from '@myrentflow/shared';
import mongoose, { type ClientSession } from 'mongoose';
import { AppError } from '../../errors/app-error.js';
import { isDuplicateKey } from '../../lib/duplicate-key.js';
import { logger } from '../../lib/logger.js';
import type { Scope } from '../access/scope.js';
import { scopedRepository } from '../access/scoped-repository.js';
import { ChargeModel } from '../billing/charge.model.js';
import { MembershipModel } from '../memberships/membership.model.js';
import { settleBills } from '../payments/allocation.js';
import { kenyanPhone } from '../payments/payment.schemas.js';
import { PropertyModel } from '../properties/property.model.js';
import { UnitModel } from '../properties/unit.model.js';
import { TenancyModel, type TenancyDocument } from '../tenancies/tenancy.model.js';
import { UserModel } from '../users/user.model.js';
import { MoveOutModel, type MoveOutDocument } from './move-out.model.js';
import { formatDay, homeName, tellStaff, tellTenant } from './move-out-notices.js';
import type {
  EndTenancyInput,
  GiveNoticeInput,
  ListMoveOutsQuery,
  RefundTo,
} from './move-out.schemas.js';
import { currentSettlement } from './refund.service.js';

const DAY = 24 * 60 * 60 * 1000;
const today = () => new Date(new Date().toISOString().slice(0, 10));

export const moveOuts = (scope: Scope) =>
  scopedRepository(MoveOutModel, scope, { property: 'propertyId', tenancy: 'tenancyId' });
const tenancies = (scope: Scope) =>
  scopedRepository(TenancyModel, scope, { property: 'propertyId', tenancy: '_id' });

async function nameOf(scope: Scope) {
  return (await UserModel.findById(scope.userId))?.name ?? 'Unknown';
}

/** Money and bank details are for the tenant and whoever approves refunds. */
export async function toMoveOutView(scope: Scope, moveOut: MoveOutDocument) {
  const base = {
    id: moveOut.id as string,
    tenancyId: moveOut.tenancyId.toString(),
    propertyId: moveOut.propertyId.toString(),
    unitId: moveOut.unitId.toString(),
    status: moveOut.status,
    moveOutDate: moveOut.moveOutDate,
    noticeDays: moveOut.noticeDays,
    reason: moveOut.reason ?? null,
    cancelReason: moveOut.cancelReason ?? null,
    requestedBy: moveOut.requestedByName,
    requestedAt: moveOut.createdAt,
  };
  const seesMoney = scope.tenancyId !== undefined || hasPermission(scope.role, 'moveout:approve');
  if (!seesMoney) return base;

  const settlement =
    moveOut.settlement ?? (moveOut.status === 'settling' ? await currentSettlement(moveOut) : null);
  return {
    ...base,
    refundTo: moveOut.refundTo,
    settlement: settlement && {
      lines: settlement.lines.map(({ label, amount }) => ({ label, amount })),
      refund: settlement.refund,
      stillOwed: settlement.stillOwed,
      depositAssumed: moveOut.depositAssumed,
      deductions: moveOut.deductions.map(({ reason, amount }) => ({ reason, amount })),
    },
    refund: moveOut.refund
      ? {
          amount: moveOut.settlement?.refund ?? 0,
          method: moveOut.refund.method,
          transactionCode: moveOut.refund.code,
          paidOn: moveOut.refund.paidOn,
          recordedBy: moveOut.completedByName ?? null,
          recordedAt: moveOut.completedAt ?? null,
        }
      : null,
  };
}

/** Fixes the date: the unit shows as "soon empty" and billing knows where to stop. */
async function schedule(moveOut: MoveOutDocument, session: ClientSession) {
  const tenancy = await TenancyModel.updateOne(
    { _id: moveOut.tenancyId, status: 'active' },
    { status: 'notice_given', moveOutDate: moveOut.moveOutDate },
    { session },
  );
  if (tenancy.matchedCount === 0) throw AppError.conflict('This tenancy has already ended');
  await UnitModel.updateOne({ _id: moveOut.unitId }, { status: 'notice_given' }, { session });
}

async function create(
  tenancy: TenancyDocument,
  date: Date,
  details: {
    reason?: string | undefined;
    requestedBy: string;
    requestedByName: string;
    refundTo: RefundTo;
  },
  needsApproval: (noticeDays: number) => boolean,
) {
  if (tenancy.status !== 'active') throw AppError.conflict('This tenancy is already ending');
  if (date < today()) throw AppError.badRequest('The move-out date is in the past');
  if (date < tenancy.startDate) throw AppError.badRequest('The tenancy starts after that date');
  if (date.getTime() > today().getTime() + 366 * DAY) {
    throw AppError.badRequest('Choose a date within a year');
  }
  const property = await PropertyModel.findById(tenancy.propertyId);
  const noticeDays = property?.noticeDays ?? 30;
  const { organizationId, propertyId, unitId, _id: tenancyId } = tenancy;
  try {
    return await mongoose.connection.transaction(async (session) => {
      const [moveOut] = await MoveOutModel.create(
        [
          {
            ...{ organizationId, propertyId, unitId, tenancyId, noticeDays },
            ...details,
            moveOutDate: date,
            status: needsApproval(noticeDays) ? 'requested' : 'scheduled',
          },
        ],
        { session },
      );
      if (moveOut!.status === 'scheduled') await schedule(moveOut!, session);
      return moveOut!;
    });
  } catch (error) {
    if (isDuplicateKey(error)) throw AppError.conflict('A move-out is already in progress');
    throw error;
  }
}

/** M-Pesa to the number on the profile, unless the tenant says otherwise. */
async function defaultRefundTo(userId: string): Promise<RefundTo> {
  const user = await UserModel.findById(userId);
  const phone = kenyanPhone.safeParse(user?.phone ?? '');
  if (!phone.success) throw AppError.badRequest('Say where the deposit refund should be sent');
  return { method: 'mpesa', phone: phone.data };
}

/** The tenant gives notice. Less than the property's notice needs the landlord's yes. */
export async function giveNotice(scope: Scope, input: GiveNoticeInput) {
  if (scope.tenancyId === undefined) throw AppError.forbidden();
  const tenancy = await tenancies(scope).getById(scope.tenancyId);
  const date = new Date(input.moveOutDate);
  const name = await nameOf(scope);
  const moveOut = await create(
    tenancy,
    date,
    {
      reason: input.reason,
      requestedBy: scope.userId,
      requestedByName: name,
      refundTo: input.refundTo ?? (await defaultRefundTo(scope.userId)),
    },
    (noticeDays) => date.getTime() < today().getTime() + noticeDays * DAY,
  );
  const early = moveOut.status === 'requested';
  await tellStaff(
    moveOut,
    early ? 'Early move-out to approve' : 'Notice given',
    [
      `${name} wants to move out on ${formatDay(date)}.`,
      ...(input.reason ? [`Reason: ${input.reason}`] : []),
      ...(early
        ? [`That is less than ${moveOut.noticeDays} days' notice. Accept or decline it.`]
        : []),
    ].join('\n\n'),
    { roles: ['caretaker', 'landlord', 'property_manager'] },
  );
  return toMoveOutView(scope, moveOut);
}

/** Staff end a tenancy, for example when the tenant gave notice in person. */
export async function endTenancy(scope: Scope, input: EndTenancyInput) {
  const tenancy = await tenancies(scope).getById(input.tenancyId);
  const date = new Date(input.moveOutDate);
  const name = await nameOf(scope);
  const tenant = await UserModel.findById(tenancy.tenantUserId);
  const phone = kenyanPhone.safeParse(tenant?.phone ?? '');
  const moveOut = await create(
    tenancy,
    date,
    {
      reason: input.reason,
      requestedBy: scope.userId,
      requestedByName: name,
      // The tenant can still fill this in or change it.
      refundTo: { method: 'mpesa', phone: phone.success ? phone.data : '' },
    },
    () => false,
  );
  const home = await homeName(moveOut);
  await tellTenant(moveOut, () => ({
    subject: `Move-out date: ${home}`,
    paragraphs: [
      `${name} set your move-out date to ${formatDay(date)}.`,
      `Reason: ${input.reason}`,
      'Check in MyRentFlow where your deposit refund should be sent. If this is a mistake, contact them now.',
    ],
  }));
  return toMoveOutView(scope, moveOut);
}

export async function approveEarly(scope: Scope, moveOutId: string) {
  const { _id } = await moveOuts(scope).getById(moveOutId);
  const approvedByName = await nameOf(scope);
  const moveOut = await mongoose.connection.transaction(async (session) => {
    const updated = await MoveOutModel.findOneAndUpdate(
      { _id, status: 'requested' },
      { status: 'scheduled', approvedByName },
      { session, returnDocument: 'after' },
    );
    if (!updated) throw AppError.conflict('This request is not waiting for an answer');
    await schedule(updated, session);
    return updated;
  });
  await tellTenant(moveOut, () => ({
    subject: 'Your move-out date is accepted',
    paragraphs: [`${approvedByName} accepted ${formatDay(moveOut.moveOutDate)}.`],
  }));
  return toMoveOutView(scope, moveOut);
}

/** Stops a move-out before it happens, and puts tenancy and unit back as they were. */
async function cancel(
  moveOut: MoveOutDocument,
  from: MoveOutDocument['status'][],
  cancelReason: string,
) {
  return mongoose.connection.transaction(async (session) => {
    const updated = await MoveOutModel.findOneAndUpdate(
      { _id: moveOut._id, status: { $in: from } },
      { status: 'cancelled', cancelReason },
      { session, returnDocument: 'after' },
    );
    if (!updated) throw AppError.conflict('This move-out can no longer be cancelled');
    const tenancy = await TenancyModel.updateOne(
      { _id: moveOut.tenancyId, status: 'notice_given' },
      { $set: { status: 'active' }, $unset: { moveOutDate: 1 } },
      { session },
    );
    if (tenancy.modifiedCount === 1) {
      await UnitModel.updateOne({ _id: moveOut.unitId }, { status: 'occupied' }, { session });
    }
    return updated;
  });
}

/** Only before the landlord answered; a fixed date is the landlord's to change. */
export async function withdraw(scope: Scope, moveOutId: string) {
  const moveOut = await moveOuts(scope).getById(moveOutId);
  const updated = await cancel(moveOut, ['requested'], 'Withdrawn by the tenant');
  await tellStaff(updated, 'Move-out withdrawn', 'The tenant is staying.');
  return toMoveOutView(scope, updated);
}

export async function cancelByStaff(scope: Scope, moveOutId: string, reason: string) {
  const moveOut = await moveOuts(scope).getById(moveOutId);
  const name = await nameOf(scope);
  const updated = await cancel(moveOut, ['requested', 'scheduled'], reason);
  await tellTenant(updated, () => ({
    subject: 'Your move-out was cancelled',
    paragraphs: [
      `${name} cancelled the move-out on ${formatDay(updated.moveOutDate)}.`,
      `Reason: ${reason}`,
    ],
  }));
  return toMoveOutView(scope, updated);
}

/** The tenant chooses M-Pesa or bank until the refund is paid, even after leaving. */
export async function changeRefundTo(scope: Scope, moveOutId: string, refundTo: RefundTo) {
  const { _id } = await moveOuts(scope).getById(moveOutId);
  const updated = await MoveOutModel.findOneAndUpdate(
    { _id, status: { $in: ['requested', 'scheduled', 'settling'] } },
    { refundTo },
    { returnDocument: 'after' },
  );
  if (!updated) throw AppError.conflict('The refund can no longer be changed');
  // Someone with a stolen login could redirect the refund, so the owner is told.
  await tellTenant(updated, () => ({
    subject: 'Where your deposit refund goes was changed',
    paragraphs: [
      `It will now be sent by ${refundTo.method === 'mpesa' ? 'M-Pesa' : 'bank transfer'}.`,
      'If this was not you, change your password and contact your landlord now.',
    ],
  }));
  return toMoveOutView(scope, updated);
}

export async function listMoveOuts(scope: Scope, { propertyId, status }: ListMoveOutsQuery) {
  const list = await moveOuts(scope)
    .find({ ...(propertyId ? { propertyId } : {}), ...(status ? { status } : {}) })
    .sort({ createdAt: -1 })
    .limit(200);
  return Promise.all(list.map((moveOut) => toMoveOutView(scope, moveOut)));
}

export async function getMoveOut(scope: Scope, moveOutId: string) {
  return toMoveOutView(scope, await moveOuts(scope).getById(moveOutId));
}

/**
 * The tenant has left: their membership becomes read-only, the unit is free,
 * and the deposit they really paid is fixed for the settlement.
 */
async function vacate({ _id }: MoveOutDocument) {
  return mongoose.connection.transaction(async (session) => {
    const moveOut = await MoveOutModel.findOne({ _id, status: 'scheduled' }).session(session);
    if (!moveOut) return null; // another server was faster
    const { tenancyId, unitId, moveOutDate } = moveOut;
    const tenancy = await TenancyModel.findOneAndUpdate(
      { _id: tenancyId },
      { $set: { status: 'vacated', vacatedAt: moveOutDate }, $inc: { ledgerVersion: 1 } },
      { session, returnDocument: 'after' },
    );
    if (!tenancy) throw new Error('Move-out without a tenancy');
    await UnitModel.updateOne({ _id: unitId }, { status: 'vacant' }, { session });
    await MembershipModel.updateMany(
      { tenancyId, role: 'tenant' },
      { role: 'former_tenant' },
      { session },
    );

    // No deposit bill means it was paid before MyRentFlow: use the agreed amount.
    const bill = await ChargeModel.findOne({ tenancyId, type: 'deposit' }).session(session);
    moveOut.depositHeld = bill ? bill.amountPaid : tenancy.terms.depositAmount;
    moveOut.depositAssumed = !bill && tenancy.terms.depositAmount > 0;
    // Nobody pays the rest of a deposit for a house they have left.
    if (bill && bill.amountPaid < bill.amount) {
      if (bill.amountPaid === 0) {
        await bill.deleteOne({ session });
      } else {
        bill.amount = bill.amountPaid;
        await bill.save({ session });
      }
    }
    await settleBills(tenancyId, session);
    moveOut.status = 'settling';
    await moveOut.save({ session });
    return moveOut;
  });
}

/** System job: moves out everyone whose last day is over. */
export async function runMoveOuts(now = new Date()) {
  const due = await MoveOutModel.find({
    status: 'scheduled',
    moveOutDate: { $lte: new Date(now.getTime() - DAY) },
  });
  const result = { movedOut: 0, failed: 0 };
  for (const moveOut of due) {
    try {
      const done = await vacate(moveOut);
      if (!done) continue;
      result.movedOut += 1;
      const home = await homeName(done);
      await tellTenant(done, () => ({
        subject: `You have moved out: ${home}`,
        paragraphs: [
          `You vacated ${home} on ${formatDay(done.moveOutDate)}.`,
          'We are processing your deposit refund. You can follow it in MyRentFlow, where all your records stay available.',
        ],
      }));
      await tellStaff(
        done,
        'Moved out, deposit to settle',
        'Inspect the house, enter any deductions, then pay the refund and record it in MyRentFlow.',
      );
    } catch (error) {
      result.failed += 1;
      logger.error({ err: error, moveOutId: moveOut.id as string }, 'Moving out failed');
    }
  }
  return result;
}
