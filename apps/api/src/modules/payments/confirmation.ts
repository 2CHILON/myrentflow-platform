import type { ClientSession, Types } from 'mongoose';
import { staffMembers } from '../memberships/staff-contacts.js';
import { notify, notifyTenant, type Link } from '../notifications/notify.js';
import { OrganizationModel } from '../organizations/organization.model.js';
import { TenancyModel } from '../tenancies/tenancy.model.js';
import { PropertyModel } from '../properties/property.model.js';
import { UnitModel } from '../properties/unit.model.js';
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

/** The tenant gets a receipt; the staff of the property hear that rent came in. */
export async function announcePayment({ _id }: PaymentDocument) {
  const payment = await PaymentModel.findById(_id);
  const receipt = payment && toPaymentView(payment).receipt;
  if (!receipt) return;
  const link: Link = { type: 'payment', id: payment._id };

  await notifyTenant(payment, link, ({ name, currency }) => {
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

  const { organizationId, propertyId, unitId, tenancyId, recordedBy, amount } = payment;
  await notify(organizationId, link, async () => {
    const [staff, property, unit, tenancy, organization] = await Promise.all([
      staffMembers(organizationId, ['caretaker', 'landlord', 'property_manager'], propertyId),
      PropertyModel.findById(propertyId),
      UnitModel.findById(unitId),
      TenancyModel.findById(tenancyId),
      OrganizationModel.findById(organizationId),
    ]);
    // Not the one who recorded it, nor a caretaker paying their own rent.
    const knows = [recordedBy?.toString(), tenancy?.tenantUserId.toString()];
    const home = `${property?.name ?? 'a property'}, ${unit?.doorNumber ?? 'unknown unit'}`;
    const money = `${organization?.currency ?? ''} ${amount}`.trim();
    return {
      to: staff.filter((user) => !knows.includes(user.id as string)),
      title: `Payment received: ${home}, ${money}`,
      body: [
        `The tenant of ${home} paid ${money}.`,
        `Receipt ${receipt.number}. Recorded by: ${receipt.recordedBy}`,
      ].join('\n\n'),
      emailTopic: 'rent_paid',
    };
  });
}
