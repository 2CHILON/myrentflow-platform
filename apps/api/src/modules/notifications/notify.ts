import type { Types } from 'mongoose';
import { logger } from '../../lib/logger.js';
import { mailer } from '../../lib/mailer.js';
import { OrganizationModel } from '../organizations/organization.model.js';
import { TenancyModel } from '../tenancies/tenancy.model.js';
import { UserModel, type EmailTopic, type UserDocument } from '../users/user.model.js';
import { NotificationModel, type LINK_TYPES } from './notification.model.js';

export interface Link {
  type: (typeof LINK_TYPES)[number];
  id: Types.ObjectId;
}

export interface Notice {
  to: UserDocument[];
  title: string;
  body: string;
  /**
   * The kind of email people may turn off. Left out: always emailed. That is the
   * default on purpose, so forgetting it can never silence a receipt, a refund
   * or a security message.
   */
  emailTopic?: EmailTopic;
}

/**
 * Tells people that something happened: in the app and by email. What happened
 * is already safe in the database, so nothing here may fail the request;
 * problems are only logged, and one bad address does not stop the others.
 */
export async function notify(
  organizationId: Types.ObjectId | null,
  link: Link,
  write: () => Promise<Notice | null>,
): Promise<void> {
  const context = { linkType: link.type, linkId: link.id.toString() };
  try {
    const notice = await write();
    if (!notice || notice.to.length === 0) return;
    const { title, body, emailTopic } = notice;
    const people = [...new Map(notice.to.map((user) => [user.id as string, user])).values()];

    await NotificationModel.insertMany(
      people.map((user) => ({ userId: user._id, organizationId, title, body, link })),
    ).catch((error: unknown) => {
      logger.error({ err: error, ...context }, 'Saving notifications failed');
    });

    const wanted = people.filter((user) => !emailTopic || !user.mutedEmails.includes(emailTopic));
    const results = await Promise.allSettled(
      wanted.map((user) => mailer.send({ to: user.email, subject: title, text: body })),
    );
    for (const result of results) {
      if (result.status === 'rejected') {
        logger.error({ err: result.reason as unknown, ...context }, 'Notification email failed');
      }
    }
  } catch (error) {
    logger.error({ err: error, ...context }, 'Notifying people failed');
  }
}

interface Message {
  subject: string;
  paragraphs: string[];
}

/** For a tenant's own money and home. Always emailed, whatever they turned off. */
export function notifyTenant(
  record: { tenancyId: Types.ObjectId; organizationId: Types.ObjectId },
  link: Link,
  write: (organization: { name: string; currency: string }) => Message,
): Promise<void> {
  return notify(record.organizationId, link, async () => {
    const [tenancy, organization] = await Promise.all([
      TenancyModel.findById(record.tenancyId),
      OrganizationModel.findById(record.organizationId),
    ]);
    const tenant =
      tenancy && (await UserModel.findOne({ _id: tenancy.tenantUserId, status: 'active' }));
    if (!tenant || !organization) return null;
    const { subject, paragraphs } = write(organization);
    return { to: [tenant], title: subject, body: paragraphs.join('\n\n') };
  });
}
