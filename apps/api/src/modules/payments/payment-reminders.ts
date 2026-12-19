import { staffMembers } from '../memberships/staff-contacts.js';
import { notify } from '../notifications/notify.js';
import { PropertyModel } from '../properties/property.model.js';
import { UnitModel } from '../properties/unit.model.js';
import { PaymentModel, type PaymentDocument } from './payment.model.js';

const DAY = 24 * 60 * 60 * 1000;
const TELL_MANAGER_AFTER = 3 * DAY;

/**
 * Asks the landlord and caretaker of the property to confirm or reject a
 * reported payment. Managers join after 3 days, or at once if nobody is assigned.
 */
export async function notifyStaff(payment: PaymentDocument, now = new Date()) {
  const { _id, organizationId, propertyId, unitId, amount, reportedCode, createdAt } = payment;
  await notify(organizationId, { type: 'payment', id: _id }, async () => {
    const [assigned, managers, property, unit] = await Promise.all([
      staffMembers(organizationId, ['landlord', 'caretaker'], propertyId),
      staffMembers(organizationId, ['property_manager']),
      PropertyModel.findById(propertyId),
      UnitModel.findById(unitId),
    ]);
    const waiting = now.getTime() - createdAt.getTime();
    const withManagers = assigned.length === 0 || waiting >= TELL_MANAGER_AFTER;
    const home = `${property?.name ?? 'a property'}, ${unit?.doorNumber ?? 'unknown unit'}`;
    const reportedAt = createdAt.toISOString().slice(0, 16).replace('T', ' ');
    return {
      to: [...assigned, ...(withManagers ? managers : [])],
      title: `Payment to confirm: ${home}`,
      body: [
        `The tenant of ${home} says they paid ${amount} with M-Pesa code ${reportedCode ?? 'unknown'}.`,
        `Reported on ${reportedAt} UTC, ${Math.floor(waiting / DAY)} day(s) ago.`,
        'Check your M-Pesa statement, then confirm or reject it in MyRentFlow.',
      ].join('\n\n'),
      emailTopic: 'payments_to_confirm',
    };
  });
}

/** System job: a reminder a day for every report nobody has handled. */
export async function remindAboutReports(now = new Date()) {
  const due = await PaymentModel.find({
    status: 'reported',
    lastNotifiedAt: { $lte: new Date(now.getTime() - DAY) },
  });
  for (const payment of due) {
    // Only the server that moves the date sends the email, if several are running.
    const claimed = await PaymentModel.updateOne(
      { _id: payment._id, status: 'reported', lastNotifiedAt: payment.lastNotifiedAt! },
      { lastNotifiedAt: now },
    );
    if (claimed.modifiedCount === 1) await notifyStaff(payment, now);
  }
}
