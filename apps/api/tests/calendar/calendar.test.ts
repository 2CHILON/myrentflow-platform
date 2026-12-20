import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { signAccessToken } from '../../src/modules/auth/tokens.js';
import { CalendarNoteModel } from '../../src/modules/calendar/calendar-note.model.js';
import { sendReminders } from '../../src/modules/calendar/calendar.service.js';
import { MembershipModel } from '../../src/modules/memberships/membership.model.js';
import { useTestDatabase } from '../helpers/db.js';
import { seedTwoOrganizations } from '../helpers/fixtures.js';
import { useTestMailer } from '../helpers/mailer.js';

useTestDatabase();
const mail = useTestMailer();
const app = createApp();

type People = Awaited<ReturnType<typeof seedTwoOrganizations>>['people'];
let people: People;
beforeEach(async () => {
  ({ people } = await seedTwoOrganizations());
});

type Method = 'get' | 'post' | 'put' | 'patch' | 'delete';
async function call(who: keyof People, method: Method, url: string, body?: object) {
  const { userId, membershipId } = people[who];
  const token = await signAccessToken(userId);
  const sent = request(app)
    [method](url)
    .set('Authorization', `Bearer ${token}`)
    .set('X-Membership-Id', membershipId);
  return body ? sent.send(body) : sent;
}

const HOUR = 60 * 60 * 1000;
const inHours = (hours: number) => new Date(Date.now() + hours * HOUR);
const note = { title: 'Call the plumber', body: 'About the tap', day: '2027-01-31' };
async function add(who: keyof People, over: object = {}) {
  const res = await call(who, 'post', '/me/calendar', { ...note, ...over });
  expect(res.status).toBe(201);
  return res.body.note as { id: string };
}
const january = '/me/calendar?from=2027-01-01&to=2027-01-31';
const titles = async (who: keyof People) =>
  (await call(who, 'get', january)).body.notes.map((n: { title: string }) => n.title);
const inbox = async (who: keyof People) =>
  (await call(who, 'get', '/me/notifications')).body.notifications;
const moveOut = () =>
  MembershipModel.updateOne({ _id: people.tenantA01.membershipId }, { role: 'former_tenant' });

describe('notes', () => {
  it('are created, listed by day, replaced and deleted', async () => {
    const { id } = await add('tenantA01');
    await add('tenantA01', { title: 'Earlier', day: '2027-01-01' });
    await add('tenantA01', { title: 'Next month', day: '2027-02-01' });
    expect(await titles('tenantA01')).toEqual(['Earlier', 'Call the plumber']);

    const url = `/me/calendar/${id}`;
    const changed = await call('tenantA01', 'put', url, { title: 'Done', day: '2027-01-30' });
    expect(changed.body.note).toEqual({
      ...{ id, title: 'Done', body: '', day: '2027-01-30', remindAt: null, reminded: false },
    });
    expect((await call('tenantA01', 'delete', url)).status).toBe(204);
    expect((await call('tenantA01', 'get', url)).status).toBe(404);
  });

  it('are invisible to everyone else, whatever their role', async () => {
    const { id } = await add('tenantA01');
    const url = `/me/calendar/${id}`;
    const others = (Object.keys(people) as (keyof People)[]).filter((who) => who !== 'tenantA01');
    for (const who of others) {
      expect(await titles(who)).toEqual([]);
      expect((await call(who, 'get', url)).status).toBe(404);
      expect((await call(who, 'put', url, note)).status).toBe(404);
      expect((await call(who, 'delete', url)).status).toBe(404);
    }
    expect(await titles('tenantA01')).toEqual(['Call the plumber']);
  });

  it('cannot be given to someone else', async () => {
    const body = { ...note, userId: people.tenantA02.userId };
    expect((await call('tenantA01', 'post', '/me/calendar', body)).status).toBe(400);
  });

  it('are not for former tenants, and need a login', async () => {
    await moveOut();
    expect((await call('tenantA01', 'get', january)).status).toBe(403);
    expect((await request(app).get(january)).status).toBe(401);
  });

  it('refuse bad days, long titles and too many days at once', async () => {
    for (const bad of [{ day: '2027-02-30' }, { title: ' ' }, { title: 'x'.repeat(121) }]) {
      const res = await call('tenantA01', 'post', '/me/calendar', { ...note, ...bad });
      expect(res.status).toBe(400);
    }
    for (const days of ['', '?from=2027-01-31&to=2027-01-01', '?from=2027-01-01&to=2027-12-31']) {
      expect((await call('tenantA01', 'get', `/me/calendar${days}`)).status).toBe(400);
    }
  });
});

describe('reminders', () => {
  it('arrive once, when their time has come, only to the owner', async () => {
    const { id } = await add('tenantA01', { remindAt: inHours(1) });
    expect(await sendReminders()).toBe(0);

    expect(await sendReminders(inHours(2))).toBe(1);
    expect(await sendReminders(inHours(3))).toBe(0);
    expect(await inbox('tenantA01')).toMatchObject([
      {
        organizationId: null,
        title: 'Reminder: Call the plumber',
        body: expect.stringMatching(/31 January 2027\.\n\nAbout the tap$/),
        link: { type: 'calendar_note', id },
        read: false,
      },
    ]);
    expect(mail.sent.map(({ subject }) => subject)).toEqual(['Reminder: Call the plumber']);
    expect(await inbox('acmeManager')).toEqual([]);
    expect((await call('tenantA01', 'get', `/me/calendar/${id}`)).body.note.reminded).toBe(true);
  });

  it('are sent once when two servers look at the same moment', async () => {
    await add('tenantA01', { remindAt: inHours(1) });
    const [one, two] = await Promise.all([sendReminders(inHours(2)), sendReminders(inHours(2))]);
    expect(one + two).toBe(1);
    expect(mail.sent).toHaveLength(1);
  });

  it('come without an email if that is turned off', async () => {
    await call('tenantA01', 'patch', '/me/notifications/settings', { calendar: false });
    await add('tenantA01', { remindAt: inHours(1) });
    await sendReminders(inHours(2));
    expect(mail.sent).toEqual([]);
    expect(await inbox('tenantA01')).toHaveLength(1);
  });

  it('cannot be in the past, but a sent one may stay when the text changes', async () => {
    const remindAt = inHours(-1);
    const past = await call('tenantA01', 'post', '/me/calendar', { ...note, remindAt });
    expect(past.status).toBe(400);

    const { id } = await add('tenantA01');
    await CalendarNoteModel.updateOne({ _id: id }, { remindAt, remindedAt: remindAt });
    const url = `/me/calendar/${id}`;
    const text = await call('tenantA01', 'put', url, { ...note, title: 'New text', remindAt });
    expect(text.body.note).toMatchObject({ title: 'New text', reminded: true });

    const later = await call('tenantA01', 'put', url, { ...note, remindAt: inHours(1) });
    expect(later.body.note.reminded).toBe(false);
    expect(await sendReminders(inHours(2))).toBe(1);
  });

  it('disappear with their note', async () => {
    const { id } = await add('tenantA01', { remindAt: inHours(1) });
    await sendReminders(inHours(2));
    await call('tenantA01', 'delete', `/me/calendar/${id}`);
    expect(await inbox('tenantA01')).toEqual([]);
  });

  it('stop for someone who has no calendar any more', async () => {
    await add('tenantA01', { remindAt: inHours(1) });
    await moveOut();
    expect(await sendReminders(inHours(2))).toBe(0);
    expect(mail.sent).toEqual([]);
  });
});
