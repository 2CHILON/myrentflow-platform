import { Router } from 'express';
import { authenticate, currentUserId } from '../../middleware/authenticate.js';
import { requirePermission } from '../../middleware/authorize.js';
import { pathParam, validateBody } from '../../middleware/validate.js';
import { listNotesSchema, noteSchema } from './calendar.schemas.js';
import * as service from './calendar.service.js';

/**
 * Mounted at /me/calendar. The permission says who has a calendar; the notes
 * themselves are found by the person's id only, never by role or organization.
 */
export const calendarRouter = Router();
calendarRouter.use(authenticate, requirePermission('calendar:manage'));

calendarRouter.get('/', async (req, res) => {
  const query = listNotesSchema.parse(req.query);
  res.json({ notes: await service.listNotes(currentUserId(req), query) });
});

calendarRouter.post('/', validateBody(noteSchema), async (req, res) => {
  res.status(201).json({ note: await service.createNote(currentUserId(req), req.body) });
});

calendarRouter.get('/:noteId', async (req, res) => {
  res.json({ note: await service.getNote(currentUserId(req), pathParam(req, 'noteId')) });
});

calendarRouter.put('/:noteId', validateBody(noteSchema), async (req, res) => {
  const noteId = pathParam(req, 'noteId');
  res.json({ note: await service.replaceNote(currentUserId(req), noteId, req.body) });
});

calendarRouter.delete('/:noteId', async (req, res) => {
  await service.deleteNote(currentUserId(req), pathParam(req, 'noteId'));
  res.status(204).end();
});
