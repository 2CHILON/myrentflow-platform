import type { ClientSession, Types } from 'mongoose';
import { logger } from '../../lib/logger.js';
import { mailer } from '../../lib/mailer.js';
import { OrganizationModel } from '../organizations/organization.model.js';
import { TenancyModel } from '../tenancies/tenancy.model.js';
import { UserModel } from '../users/user.model.js';
import { settleBills } from './allocation.js';
import {
  PaymentModel,
  toPaymentView,
  type PaymentDocument,
  type PaymentStatus,
} from './payment.model.js';

interface Confirmation {
  /** The statuses this confirmation may follow. */
  from: PaymentStatus[];
  mpesaReceipt?: string | undefined;
  /** The staff member who confirmed it; left out when Safaricom did. */
  by?: { recordedBy: string; recordedByName: string };
}

export async function nextReceiptNumber(organizationId: Types.ObjectId, session: ClientSession) {
  const organization = await OrganizationModel.findByIdAndUpdate(
    organizationId,
    { $inc: { lastReceiptNumber: 1 } },
    { session, returnDocument: 'after' },
  );
  if (!organization) throw new Error('Payment without an organization');
  return organization.lastReceiptNumber;
}

/**
 * Marks a payment as paid, numbers its receipt and settles the oldest bills.
 * Used for Safaricom's confirmations and for staff alike, so a tenant gets the
 * same result either way. Returns false if it was already handled.
 */
export async function applyConfirmation(
  { _id, amount, organizationId, tenancyId }: PaymentDocument,
  { from, mpesaReceipt, by }: Confirmation,
  session: ClientSession,
): Promise<boolean> {
  const updated = await PaymentModel.findOneAndUpdate(
    { _id, status: { $in: from } },
    {
      $set: {
        status: 'confirmed',
        confirmedAt: new Date(),
        unallocated: amount,
        ...by,
        ...(mpesaReceipt ? { mpesaReceipt } : {}),
      },
      $unset: { failureReason: 1 },
    },
    { session, returnDocument: 'after' },
  );
  if (!updated) return false;

  updated.receiptNumber = await nextReceiptNumber(organizationId, session);
  await updated.save({ session });
  await settleBills(tenancyId, session);
  return true;
}

interface Message {
  subject: string;
  paragraphs: string[];
}

/** What happened is already safe in the database, so a failed email is only logged. */
export async function emailTenant(
  { _id, tenancyId, organizationId }: Pick<PaymentDocument, '_id' | 'tenancyId' | 'organizationId'>,
  write: (organization: { name: string; currency: string }) => Message,
) {
  try {
    const [tenancy, organization] = await Promise.all([
      TenancyModel.findById(tenancyId),
      OrganizationModel.findById(organizationId),
    ]);
    const tenant = tenancy && (await UserModel.findById(tenancy.tenantUserId));
    if (!tenant || !organization) return;
    const { subject, paragraphs } = write(organization);
    await mailer.send({ to: tenant.email, subject, text: paragraphs.join('\n\n') });
  } catch (error) {
    logger.error({ err: error, recordId: _id }, 'Email to a tenant failed');
  }
}

export async function emailReceipt({ _id }: PaymentDocument) {
  const payment = await PaymentModel.findById(_id);
  const receipt = payment && toPaymentView(payment).receipt;
  if (!receipt) return;

  await emailTenant(payment, ({ name, currency }) => {
    const lines = receipt.paidFor.map((p) => `- ${p.type} ${p.period}: ${currency} ${p.amount}`);
    if (receipt.credit > 0) {
      lines.push(`- credit for your next bill: ${currency} ${receipt.credit}`);
    }
    return {
      subject: `Receipt ${receipt.number}: ${currency} ${payment.amount}`,
      paragraphs: [
        `${name} received ${currency} ${payment.amount}.`,
        lines.join('\n'),
        ...(receipt.mpesaReceipt ? [`M-Pesa code: ${receipt.mpesaReceipt}`] : []),
        `Recorded by: ${receipt.recordedBy}`,
      ],
    };
  });
}
