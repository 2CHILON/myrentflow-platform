import { logger } from '../../lib/logger.js';
import { mailer } from '../../lib/mailer.js';
import { staffEmails } from '../memberships/staff-contacts.js';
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
  try {
    const { organizationId, propertyId, unitId, amount, reportedCode, createdAt } = payment;
    const [assigned, managers, property, unit] = await Promise.all([
      staffEmails(organizationId, ['landlord', 'caretaker'], propertyId),
      staffEmails(organizationId, ['property_manager']),
      PropertyModel.findById(propertyId),
      UnitModel.findById(unitId),
    ]);
    const waiting = now.getTime() - createdAt.getTime();
    const withManagers = assigned.length === 0 || waiting >= TELL_MANAGER_AFTER;
    const to = new Set([...assigned, ...(withManagers ? managers : [])]);

    const home = `${property?.name ?? 'a property'}, ${unit?.doorNumber ?? 'unknown unit'}`;
    const reportedAt = createdAt.toISOString().slice(0, 16).replace('T', ' ');
    const subject = `Payment to confirm: ${home}`;
    const text = [
      `The tenant of ${home} says they paid ${amount} with M-Pesa code ${reportedCode ?? 'unknown'}.`,
      `Reported on ${reportedAt} UTC, ${Math.floor(waiting / DAY)} day(s) ago.`,
      'Check your M-Pesa statement, then confirm or reject it in MyRentFlow.',
    ].join('\n\n');
    await Promise.all([...to].map((address) => mailer.send({ to: address, subject, text })));
  } catch (error) {
    logger.error(
      { err: error, paymentId: payment.id as string },
      'Telling staff about a payment failed',
    );
  }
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
