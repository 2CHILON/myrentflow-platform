import type { ClientSession, Types } from 'mongoose';
import { ChargeModel } from '../billing/charge.model.js';
import { TenancyModel } from '../tenancies/tenancy.model.js';
import { PaymentModel } from './payment.model.js';

/**
 * Uses a tenant's unspent money for their open bills, oldest due date first.
 * Whatever is left stays on the payment as credit. Called when a payment is
 * confirmed and when new bills are made, always inside a transaction.
 */
export async function settleBills(tenancyId: Types.ObjectId, session: ClientSession) {
  // Both callers write to the tenancy first. MongoDB lets only one transaction
  // change a document at a time, so a new bill and a new payment arriving
  // together are handled one after the other and cannot miss each other.
  await TenancyModel.updateOne({ _id: tenancyId }, { $inc: { ledgerVersion: 1 } }, { session });

  const payments = await PaymentModel.find({
    tenancyId,
    status: 'confirmed',
    unallocated: { $gt: 0 },
  })
    .sort({ confirmedAt: 1 })
    .session(session);
  if (payments.length === 0) return;

  const charges = await ChargeModel.find({
    tenancyId,
    $expr: { $lt: ['$amountPaid', '$amount'] },
  })
    .sort({ dueDate: 1, _id: 1 })
    .session(session);

  for (const payment of payments) {
    for (const charge of charges) {
      const amount = Math.min(payment.unallocated, charge.amount - charge.amountPaid);
      if (amount <= 0) continue;
      charge.amountPaid += amount;
      payment.unallocated -= amount;
      const { _id: chargeId, type, period } = charge;
      payment.allocations.push({ chargeId, type, period, amount });
    }
    await payment.save({ session });
  }
  for (const charge of charges) {
    if (charge.isModified()) await charge.save({ session });
  }
}
