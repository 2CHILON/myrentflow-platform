import mongoose, { type ClientSession } from 'mongoose';
import { AppError } from '../../errors/app-error.js';
import { isDuplicateKey } from '../../lib/duplicate-key.js';
import type { Scope } from '../access/scope.js';
import { revokeAllSessions } from '../auth/session.service.js';
import { ChargeModel, type ChargeDocument } from '../billing/charge.model.js';
import { nextReceiptNumber } from '../payments/confirmation.js';
import { PaymentModel } from '../payments/payment.model.js';
import { TenancyModel } from '../tenancies/tenancy.model.js';
import { UserModel } from '../users/user.model.js';
import { MoveOutModel, type MoveOutDocument } from './move-out.model.js';
import { tellStaff, tellTenant } from './move-out-notices.js';
import { moveOuts, toMoveOutView } from './move-out.service.js';
import type { CompleteInput, DeductionsInput } from './move-out.schemas.js';
import { calculateSettlement, type Settlement } from './settlement.js';

/**
 * Settling the deposit. MyRentFlow never sends money: the landlord pays the
 * refund from their own M-Pesa or bank and records the transaction here.
 */

const openBills = (tenancyId: mongoose.Types.ObjectId, session: ClientSession | null) =>
  ChargeModel.find({ tenancyId, $expr: { $lt: ['$amountPaid', '$amount'] } })
    .sort({ dueDate: 1, _id: 1 })
    .session(session);

const creditOf = (tenancyId: mongoose.Types.ObjectId, session: ClientSession | null) =>
  PaymentModel.find({ tenancyId, status: 'confirmed', unallocated: { $gt: 0 } }).session(session);

const unpaid = (bill: ChargeDocument) => bill.amount - bill.amountPaid;

/** The breakdown as it is now; bills and payments may still change until it is completed. */
export async function currentSettlement(
  { tenancyId, depositHeld, deductions }: MoveOutDocument,
  session: ClientSession | null = null,
): Promise<Settlement> {
  const bills = await openBills(tenancyId, session);
  const paidAhead = await creditOf(tenancyId, session);
  return calculateSettlement({
    depositHeld,
    credit: paidAhead.reduce((sum, payment) => sum + payment.unallocated, 0),
    unpaidBills: bills.map((bill) => ({
      label: `${bill.type} ${bill.period}`,
      amount: unpaid(bill),
    })),
    deductions,
  });
}

const describe = ({ lines, refund, stillOwed }: Settlement, currency: string) =>
  [
    ...lines.map(({ label, amount }) => `${label}: ${currency} ${amount}`),
    stillOwed > 0 ? `You still owe: ${currency} ${stillOwed}` : `Refund: ${currency} ${refund}`,
  ].join('\n');

/** A settlement this person may decide about; nobody settles their own deposit. */
async function openSettlement(scope: Scope, moveOutId: string) {
  const moveOut = await moveOuts(scope).getById(moveOutId);
  const tenancy = await TenancyModel.findById(moveOut.tenancyId);
  if (tenancy?.tenantUserId.toString() === scope.userId) {
    throw AppError.forbidden('Someone else must settle your own deposit');
  }
  if (moveOut.status !== 'settling') {
    throw AppError.conflict('The deposit can only be settled after the tenant has moved out');
  }
  const user = await UserModel.findById(scope.userId);
  return { moveOut, name: user?.name ?? 'Unknown', tenantUserId: tenancy!.tenantUserId };
}

/** Replaces the list of deductions, and shows the tenant the new breakdown. */
export async function setDeductions(scope: Scope, moveOutId: string, input: DeductionsInput) {
  const { moveOut, name } = await openSettlement(scope, moveOutId);
  if (input.depositHeld !== undefined && !moveOut.depositAssumed) {
    throw AppError.conflict('The deposit was paid through MyRentFlow, so its amount is fixed');
  }
  const updated = await MoveOutModel.findOneAndUpdate(
    { _id: moveOut._id, status: 'settling' },
    {
      deductions: input.deductions.map((deduction) => ({ ...deduction, addedByName: name })),
      ...(input.depositHeld === undefined ? {} : { depositHeld: input.depositHeld }),
    },
    { returnDocument: 'after' },
  );
  if (!updated) throw AppError.conflict('This deposit is already settled');
  const settlement = await currentSettlement(updated);
  await tellTenant(updated, ({ currency }) => ({
    subject: 'Your deposit breakdown',
    paragraphs: [
      describe(settlement, currency),
      'If something is wrong, contact your landlord before the refund is paid.',
    ],
  }));
  return toMoveOutView(scope, updated);
}

/** Open bills that the deposit covers become paid, with a receipt like any payment. */
async function payBillsFromDeposit(
  moveOut: MoveOutDocument,
  total: number,
  by: { recordedBy: string; recordedByName: string },
  session: ClientSession,
) {
  if (total === 0) return;
  const { organizationId, propertyId, unitId, tenancyId } = moveOut;
  const allocations = [];
  let left = total;
  for (const bill of await openBills(tenancyId, session)) {
    const amount = Math.min(left, unpaid(bill));
    if (amount === 0) break;
    bill.amountPaid += amount;
    left -= amount;
    await bill.save({ session });
    allocations.push({ chargeId: bill._id, type: bill.type, period: bill.period, amount });
  }
  await PaymentModel.create(
    [
      {
        ...{ organizationId, propertyId, unitId, tenancyId, allocations },
        ...by,
        method: 'deposit',
        amount: total,
        status: 'confirmed',
        confirmedAt: new Date(),
        receiptNumber: await nextReceiptNumber(organizationId, session),
      },
    ],
    { session },
  );
}

/**
 * Records the refund the landlord has paid, and closes the tenancy. The amount
 * must match the breakdown, so a late payment or a changed deduction can never
 * slip by unnoticed. Afterwards the tenant is told, and signed out everywhere.
 */
export async function completeMoveOut(scope: Scope, moveOutId: string, input: CompleteInput) {
  const { moveOut, name, tenantUserId } = await openSettlement(scope, moveOutId);
  const { _id, tenancyId } = moveOut;
  const now = new Date();
  const paidOn = new Date(input.paidOn ?? now.toISOString().slice(0, 10));
  if (paidOn > now) throw AppError.badRequest('The payment date is in the future');

  let completed: { moveOut: MoveOutDocument; settlement: Settlement };
  try {
    completed = await mongoose.connection.transaction(async (session) => {
      // Writing to the tenancy first makes new payments and bills wait their turn.
      await TenancyModel.updateOne({ _id: tenancyId }, { $inc: { ledgerVersion: 1 } }, { session });
      const current = await MoveOutModel.findOne({ _id, status: 'settling' }).session(session);
      if (!current) throw AppError.conflict('This deposit is already settled');
      const waiting = await PaymentModel.exists({
        tenancyId,
        status: { $in: ['pending', 'reported'] },
      }).session(session);
      if (waiting) {
        throw AppError.conflict('A payment of this tenant is waiting; confirm or reject it first');
      }

      const settlement = await currentSettlement(current, session);
      if (input.amount !== settlement.refund) {
        throw AppError.conflict(`The refund in the breakdown is ${settlement.refund}`);
      }
      const by = { recordedBy: scope.userId, recordedByName: name };
      await payBillsFromDeposit(current, settlement.billsPaid, by, session);
      for (const payment of await creditOf(tenancyId, session)) {
        payment.refunded = payment.unallocated;
        payment.unallocated = 0;
        await payment.save({ session });
      }

      current.set({
        status: 'completed',
        settlement,
        completedAt: now,
        completedBy: scope.userId,
        completedByName: name,
        ...(settlement.refund > 0
          ? { refund: { method: input.method, code: input.transactionCode, paidOn } }
          : {}),
      });
      await current.save({ session });
      await TenancyModel.updateOne({ _id: tenancyId }, { status: 'closed' }, { session });
      return { moveOut: current, settlement };
    });
  } catch (error) {
    if (isDuplicateKey(error)) {
      throw AppError.conflict('This transaction code already belongs to another refund');
    }
    throw error;
  }

  const { refund } = completed.moveOut;
  await tellTenant(completed.moveOut, ({ currency }) => ({
    subject: refund ? 'Your deposit refund has been paid' : 'Your deposit has been settled',
    paragraphs: [
      describe(completed.settlement, currency),
      ...(refund
        ? [
            `Paid by ${refund.method === 'mpesa' ? 'M-Pesa' : 'bank transfer'}, code ${refund.code}.`,
          ]
        : []),
      'This is the last message about this home. You are now logged out, but your account stays: log in with the same details to see your records or join your next home.',
    ],
  }));
  await tellStaff(
    completed.moveOut,
    refund ? 'Deposit refunded' : 'Deposit settled',
    `${name} recorded a refund of ${completed.settlement.refund}${refund ? `, code ${refund.code}` : ''}.`,
    { except: scope.userId },
  );
  await revokeAllSessions(tenantUserId);
  return toMoveOutView(scope, completed.moveOut);
}
