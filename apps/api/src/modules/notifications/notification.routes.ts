import { Router } from 'express';
import { authenticate, currentUserId } from '../../middleware/authenticate.js';
import { pathParam, validateBody } from '../../middleware/validate.js';
import { emailSettingsSchema, listNotificationsSchema } from './notification.schemas.js';
import * as service from './notification.service.js';

/**
 * Mounted at /me/notifications. They belong to the person, not to a role, so
 * being signed in is enough and no membership has to be chosen.
 */
export const notificationRouter = Router();
notificationRouter.use(authenticate);

notificationRouter.get('/', async (req, res) => {
  const query = listNotificationsSchema.parse(req.query);
  res.json(await service.listNotifications(currentUserId(req), query));
});

notificationRouter.post('/read-all', async (req, res) => {
  await service.markAllRead(currentUserId(req));
  res.status(204).end();
});

notificationRouter.post('/:notificationId/read', async (req, res) => {
  await service.markRead(currentUserId(req), pathParam(req, 'notificationId'));
  res.status(204).end();
});

notificationRouter.get('/settings', async (req, res) => {
  res.json({ emails: await service.getEmailSettings(currentUserId(req)) });
});

notificationRouter.patch('/settings', validateBody(emailSettingsSchema), async (req, res) => {
  res.json({ emails: await service.updateEmailSettings(currentUserId(req), req.body) });
});
