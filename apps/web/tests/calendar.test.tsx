import { fireEvent, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import type { CalendarNote, Charge, MyHome } from '../src/api/types';
import { menuFor } from '../src/layout/menu';
import {
  homeDays,
  localDay,
  moveMonth,
  reminderAt,
  reminderParts,
  weeksOf,
} from '../src/lib/calendar';
import { open, requests, routes, tenant, user } from './pretend-api';

const home: MyHome = {
  tenancy: { status: 'active', startDate: '2024-06-01', moveOutDate: null, vacatedAt: null },
  property: { name: 'Palm Court', location: null, noticeDays: 30 },
  rentDueDay: 5,
  firstPayment: null,
  unit: { doorNumber: '101' },
  images: [],
};
const charge = (period: string, over: Partial<Charge> = {}): Charge => ({
  id: period,
  type: 'rent',
  period,
  amount: 9000,
  amountPaid: 0,
  status: 'unpaid',
  dueDate: `${period}-05T00:00:00.000Z`,
  overdue: false,
  meter: null,
  ...over,
});

describe('days of the calendar', () => {
  it('shows whole weeks from Monday', () => {
    const weeks = weeksOf('2027-01-15'); // 1 January 2027 is a Friday
    expect(weeks).toHaveLength(5);
    expect(weeks[0]?.[0]).toBe('2026-12-28');
    expect(weeks[0]?.[4]).toBe('2027-01-01');
    expect(weeks.at(-1)?.at(-1)).toBe('2027-01-31');
    expect(weeksOf('2027-02-10')).toHaveLength(4); // 28 days from a Monday
  });

  it('moves to other months, also across a year', () => {
    expect(moveMonth('2027-01-31', 1)).toBe('2027-02-01');
    expect(moveMonth('2027-01-31', -1)).toBe('2026-12-01');
  });

  it('turns a reminder into a moment and back', () => {
    const moment = reminderAt('2027-03-01', 1, '08:30');
    expect(localDay(new Date(moment))).toBe('2027-02-28');
    expect(reminderParts('2027-03-01', moment)).toEqual({ daysBefore: 1, time: '08:30' });
  });

  it('fills in rent due days: from the bills, then from the property', () => {
    const bills = [
      charge('2026-12', { status: 'paid' }),
      charge('2027-01'),
      charge('2027-01', { type: 'water' }),
    ];
    const on = (month: string, over = home) => homeDays(month, over, bills, '2027-01');
    const billed = [
      { day: '2026-12-05', title: 'Rent due (paid)' },
      { day: '2027-01-05', title: 'Rent due' },
    ];
    expect(on('2027-01')).toEqual(billed);
    expect(on('2027-02')).toEqual([...billed, { day: '2027-02-05', title: 'Rent due' }]);

    const leaving: MyHome = {
      ...home,
      tenancy: { ...home.tenancy, status: 'notice_given', moveOutDate: '2027-02-20' },
    };
    const last = { day: '2027-02-20', title: 'Moving out' };
    expect(on('2027-02', leaving)).toContainEqual(last);
    expect(on('2027-02', leaving)).toContainEqual({ day: '2027-02-05', title: 'Rent due' });
    expect(on('2027-03', leaving)).toEqual([...billed, last]);
  });
});

describe('the calendar page', () => {
  const plumber: CalendarNote = {
    id: 'n1',
    title: 'Call the plumber',
    body: 'About the tap',
    day: '2027-01-12',
    remindAt: null,
    reminded: false,
  };
  beforeEach(() => {
    routes['GET /me'] = { user, memberships: [tenant] };
    routes['GET /me/home'] = home;
    routes['GET /me/bills'] = { owed: 0, overdue: 0, credit: 0, charges: [charge('2027-01')] };
    routes['GET /me/calendar'] = { notes: [plumber] };
    routes['GET /me/calendar/n1'] = { note: plumber };
  });

  it('shows a month, and what is on the chosen day', async () => {
    open('/calendar?day=2027-01-12');
    expect(await screen.findByRole('heading', { name: 'January 2027' })).toBeTruthy();
    expect(await screen.findByRole('link', { name: /Call the plumber/ })).toBeTruthy();

    await userEvent.click(await screen.findByRole('button', { name: '5 Jan 2027: Rent due' }));
    expect(screen.getByText('Filled in for you')).toBeTruthy();
    expect(screen.queryByRole('link', { name: /Call the plumber/ })).toBeNull();

    await userEvent.click(screen.getByRole('button', { name: 'Next month' }));
    expect(await screen.findByRole('heading', { name: 'February 2027' })).toBeTruthy();
    expect(screen.getByText('Nothing on this day.')).toBeTruthy();
  });

  it('saves a new note with a reminder, and returns to its day', async () => {
    routes['POST /me/calendar'] = { note: plumber };
    open('/calendar/new?day=2027-01-12');
    await userEvent.type(await screen.findByLabelText('Title'), 'Call the plumber');
    expect(screen.queryByLabelText('At')).toBeNull();
    await userEvent.selectOptions(screen.getByLabelText('Remind me'), 'The day before');
    fireEvent.change(screen.getByLabelText('At'), { target: { value: '09:15' } });
    await userEvent.click(screen.getByRole('button', { name: 'Save note' }));

    expect(await screen.findByRole('heading', { name: '12 Jan 2027' })).toBeTruthy();
    expect(requests.find(({ key }) => key === 'POST /me/calendar')?.body).toEqual({
      title: 'Call the plumber',
      body: '',
      day: '2027-01-12',
      remindAt: new Date('2027-01-11T09:15:00').toISOString(),
    });
  });

  it('changes a note and keeps its reminder', async () => {
    // Not on a whole minute, which the form cannot show.
    const remindAt = new Date('2027-01-09T07:00:42').toISOString();
    const note = { ...plumber, remindAt, reminded: true };
    routes['GET /me/calendar/n1'] = { note };
    routes['PUT /me/calendar/n1'] = { note };
    open('/calendar/n1');
    const title = await screen.findByLabelText<HTMLInputElement>('Title');
    expect(title.value).toBe('Call the plumber');
    expect(screen.getByLabelText<HTMLSelectElement>('Remind me').value).toBe('3');
    await userEvent.type(title, '!');
    await userEvent.click(screen.getByRole('button', { name: 'Save note' }));

    await screen.findByRole('heading', { name: '12 Jan 2027' });
    expect(requests.find(({ key }) => key === 'PUT /me/calendar/n1')?.body).toMatchObject({
      title: 'Call the plumber!',
      remindAt,
    });
  });

  it('deletes a note and goes back to the calendar', async () => {
    routes['DELETE /me/calendar/n1'] = null;
    open('/calendar/n1');
    await userEvent.click(await screen.findByText('Delete this note'));
    await userEvent.click(screen.getByRole('button', { name: 'Delete for good' }));
    expect(await screen.findByRole('heading', { name: '12 Jan 2027' })).toBeTruthy();
    expect(requests.some(({ key }) => key === 'DELETE /me/calendar/n1')).toBe(true);
  });

  it('is opened by a reminder', async () => {
    const reminder = {
      id: 'x1',
      organizationId: null,
      title: 'Reminder: Call the plumber',
      body: 'For Tuesday 12 January 2027.',
      link: { type: 'calendar_note', id: 'n1' },
      createdAt: '2027-01-12T05:00:00.000Z',
      read: true,
    };
    routes['GET /me/notifications'] = { unread: 0, notifications: [reminder], next: null };
    open('/notifications');
    await userEvent.click(await screen.findByText('Reminder: Call the plumber'));
    expect(screen.getByRole('link', { name: 'Open' }).getAttribute('href')).toBe('/calendar/n1');
  });

  it('is for everyone except former tenants', () => {
    const labels = (role: 'former_tenant' | 'caretaker' | 'property_manager') =>
      menuFor(role).map(({ label }) => label);
    expect(labels('caretaker')).toContain('Calendar');
    expect(labels('property_manager')).toContain('Calendar');
    expect(labels('former_tenant')).not.toContain('Calendar');
  });
});
