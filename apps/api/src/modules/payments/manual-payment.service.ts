import mongoose, { type Types } from 'mongoose';
import { AppError } from '../../errors/app-error.js';
import { isDuplicateKey } from '../../lib/duplicate-key.js';
import type { Scope } from '../access/scope.js';
import { scopedRepository } from '../access/scoped-repository.js';
import { ChargeModel } from '../billing/charge.model.js';
import { notifyTenant } from '../notifications/notify.js';
import { TenancyModel, type TenancyDocument } from '../tenancies/tenancy.model.js';
import { UserModel } from '../users/user.model.js';
import { settleBills } from './allocation.js';
import { announcePayment, applyConfirmation, nextReceiptNumber } from './confirmation.js';
import { notifyStaff } from './payment-reminders.js';
import { PaymentModel, toPaymentView } from './payment.model.js';
import type { RecordPaymentInput, ReportPaymentInput } from './payment.schemas.js';

/**
 * Payments made straight to a Till or Paybill, without our prompt. The tenant
 * reports the M-Pesa code, and staff confirm it against their own M-Pesa
 * statement; or staff record it themselves. Nothing here is ever edited or
 * deleted: a mistake is cancelled by a second entry.
 */

const payments = (scope: Scope) =>
  scopedRepository(PaymentModel, scope, { property: 'propertyId', tenancy: 'tenancyId' });
const tenancies = (scope: Scope) =>
  scopedRepository(TenancyModel, scope, { property: 'propertyId', tenancy: '_id' });

const alreadyHandled = () => AppError.conflict('Someone has already handled this payment');
const alreadyReported = () => AppError.conflict('This M-Pesa code is already reported');
const codeUsed = () => AppError.conflict('This M-Pesa code already belongs to another payment');

/** The staff member's name is copied, so a receipt still shows it if it changes later. */
async function signature(scope: Scope) {
  const user = await UserModel.findById(scope.userId);
  return { recordedBy: scope.userId, recordedByName: user?.name ?? 'Unknown' };
}

/** A caretaker who also rents here must not confirm their own rent. */
function refuseOwn(scope: Scope, tenancy: TenancyDocument) {
  if (tenancy.tenantUserId.toString() === scope.userId) {
    throw AppError.forbidden('Someone else must handle your own rent');
  }
}

function paidOn(date?: string) {
  const today = new Date(new Date().toISOString().slice(0, 10));
  const day = date ? new Date(date) : today;
  if (day > today) throw AppError.badRequest('The payment date is in the future');
  return day;
}

const reportFor = (tenancy: TenancyDocument, input: ReportPaymentInput) => ({
  organizationId: tenancy.organizationId,
  propertyId: tenancy.propertyId,
  unitId: tenancy.unitId,
  tenancyId: tenancy._id,
  method: 'mpesa' as const,
  amount: input.amount,
  reportedCode: input.mpesaCode,
  paidOn: paidOn(input.paidOn),
  status: 'reported' as const,
  lastNotifiedAt: new Date(),
});

const reload = async (id: Types.ObjectId) => toPaymentView((await PaymentModel.findById(id))!);

/** "I've paid": waits for staff, and proves when the tenant said so. */
export async function reportPayment(scope: Scope, input: ReportPaymentInput) {
  if (scope.tenancyId === undefined) throw AppError.forbidden();
  const tenancy = await tenancies(scope).getById(scope.tenancyId);
  const settled = await PaymentModel.exists({
    tenancyId: tenancy._id,
    mpesaReceipt: input.mpesaCode,
    status: 'confirmed',
  });
  if (settled) throw AppError.conflict('You already have a receipt for this M-Pesa code');

  try {
    const payment = await PaymentModel.create(reportFor(tenancy, input));
    await notifyStaff(payment);
    return toPaymentView(payment);
  } catch (error) {
    if (isDuplicateKey(error)) throw alreadyReported();
    throw error;
  }
}

/** A report that this staff member may decide about. */
async function openReport(scope: Scope, paymentId: string) {
  const payment = await payments(scope).getById(paymentId);
  if (payment.status !== 'reported') throw alreadyHandled();
  refuseOwn(scope, await tenancies(scope).getById(payment.tenancyId.toString()));
  return payment;
}

/** Staff saw the money on their M-Pesa statement. */
export async function confirmReport(scope: Scope, paymentId: string) {
  const payment = await openReport(scope, paymentId);
  const by = await signature(scope);
  const mpesaReceipt = payment.reportedCode ?? undefined;
  try {
    const confirmed = await mongoose.connection.transaction((session) =>
      applyConfirmation(payment, { from: ['reported'], mpesaReceipt, by }, session),
    );
    if (!confirmed) throw alreadyHandled();
  } catch (error) {
    if (isDuplicateKey(error)) throw codeUsed();
    throw error;
  }
  await announcePayment(payment);
  return reload(payment._id);
}

export async function rejectReport(scope: Scope, paymentId: string, reason: string) {
  const payment = await openReport(scope, paymentId);
  const rejected = await PaymentModel.updateOne(
    { _id: payment._id, status: 'reported' },
    { status: 'rejected', failureReason: reason, ...(await signature(scope)) },
  );
  if (rejected.modifiedCount === 0) throw alreadyHandled();
  await notifyTenant(payment, { type: 'payment', id: payment._id }, () => ({
    subject: 'Your payment was not confirmed',
    paragraphs: [
      `The payment you reported (${payment.reportedCode ?? 'no code'}) was not confirmed.`,
      `Reason: ${reason}`,
    ],
  }));
  return reload(payment._id);
}

/** Staff enter a payment the tenant did not report. */
export async function recordPayment(scope: Scope, input: RecordPaymentInput) {
  const tenancy = await tenancies(scope).getById(input.tenancyId);
  refuseOwn(scope, tenancy);
  const by = await signature(scope);
  const details = reportFor(tenancy, input);
  try {
    const payment = await mongoose.connection.transaction(async (session) => {
      const [created] = await PaymentModel.create([details], { session });
      await applyConfirmation(
        created!,
        { from: ['reported'], mpesaReceipt: input.mpesaCode, by },
        session,
      );
      return created!;
    });
    await announcePayment(payment);
    return await reload(payment._id);
  } catch (error) {
    if (!isDuplicateKey(error)) throw error;
    const waiting = await PaymentModel.exists({
      tenancyId: tenancy._id,
      reportedCode: input.mpesaCode,
      status: 'reported',
    });
    throw waiting
      ? AppError.conflict('The tenant already reported this code; confirm that report instead')
      : codeUsed();
  }
}

/**
 * Cancels a payment that staff confirmed by mistake: a second entry with its own
 * number, reason and name. The first stays as it was, marked as reversed, and
 * the bills it paid are open again.
 */
export async function reversePayment(scope: Scope, paymentId: string, reason: string) {
  const original = await payments(scope).getById(paymentId);
  if (original.status !== 'confirmed') {
    throw AppError.conflict('Only a confirmed payment can be reversed');
  }
  if (original.method === 'deposit') {
    throw AppError.conflict('This was paid from the deposit when the tenant moved out');
  }
  if (!original.recordedBy) {
    throw AppError.conflict('Safaricom confirmed this payment itself; it cannot be reversed here');
  }
  refuseOwn(scope, await tenancies(scope).getById(original.tenancyId.toString()));
  const by = await signature(scope);

  const reversalId = await mongoose.connection.transaction(async (session) => {
    // Writing to the tenancy first makes new bills and payments wait their turn.
    await TenancyModel.updateOne(
      { _id: original.tenancyId },
      { $inc: { ledgerVersion: 1 } },
      { session },
    );
    const payment = await PaymentModel.findOneAndUpdate(
      { _id: original._id, status: 'confirmed' },
      { status: 'reversed' },
      { session, returnDocument: 'after' },
    );
    if (!payment) throw AppError.conflict('This payment is already reversed');

    for (const { chargeId, amount } of payment.allocations) {
      await ChargeModel.updateOne(
        { _id: chargeId },
        { $inc: { amountPaid: -amount } },
        { session },
      );
    }
    const { organizationId, propertyId, unitId, tenancyId, method, amount } = payment;
    const [reversal] = await PaymentModel.create(
      [
        {
          ...{ organizationId, propertyId, unitId, tenancyId, method, amount },
          ...by,
          status: 'reversal',
          reversalOf: payment._id,
          failureReason: reason,
          confirmedAt: new Date(),
          receiptNumber: await nextReceiptNumber(organizationId, session),
        },
      ],
      { session },
    );
    await settleBills(tenancyId, session); // other credit may pay the reopened bills
    return reversal!._id;
  });

  await notifyTenant(original, { type: 'payment', id: original._id }, ({ currency }) => ({
    subject: 'A payment was reversed',
    paragraphs: [
      `${by.recordedByName} reversed your payment of ${currency} ${original.amount} (${original.mpesaReceipt ?? 'no code'}).`,
      `Reason: ${reason}`,
    ],
  }));
  return reload(reversalId);
}
