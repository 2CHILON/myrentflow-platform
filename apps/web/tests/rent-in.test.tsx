import { fireEvent, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReceivedProperty } from '../src/api/types';
import { daysOf } from '../src/lib/format';
import { addUp, linesFor, type Part } from '../src/lib/rent-in';
import { caretaker, open, requests, routes, user } from './pretend-api';

const sunrise: ReceivedProperty = {
  id: 'h1',
  name: 'Sunrise',
  received: 14000,
  rent: 12000,
  serviceCharge: 500,
  water: 900,
  electricity: 0,
  garbage: 300,
  fees: 0,
  paidAhead: 300,
  deposits: 12000,
  outstanding: 5000,
  repairs: 2500,
  payments: [
    {
      id: 'p1',
      paidAt: '2027-01-05T00:00:00.000Z',
      doorNumber: '101',
      tenantName: 'Tom Mwangi',
      mpesaReceipt: 'TLJ7ABC123',
      amount: 14000,
    },
  ],
};
const palm: ReceivedProperty = {
  ...sunrise,
  ...{ id: 'h2', name: 'Palm Court', received: 9000, rent: 9000, serviceCharge: 0, water: 0 },
  ...{ garbage: 0, paidAhead: 0, deposits: 0, outstanding: 0, repairs: 0, payments: [] },
};

describe('the lines of the report', () => {
  const read = (...parts: Part[]) =>
    linesFor(sunrise, new Set(parts)).map(({ label, value }) => `${label}: ${value}`);

  it('is only the amount received at first', () => {
    expect(read()).toEqual(['Received: KES 14,000']);
  });

  it('subtracts down to the rent, and then the repairs', () => {
    expect(read('services', 'repairs')).toEqual([
      'Received: KES 14,000',
      'Less service charge: − KES 500',
      'Less water: − KES 900',
      'Less garbage: − KES 300',
      'Less money paid ahead, not used for a bill yet: − KES 300',
      'Rent only: KES 12,000',
      'Less repair costs: − KES 2,500',
      'Left after repairs: KES 9,500',
    ]);
    expect(read('repairs').at(-1)).toBe('Left after repairs: KES 11,500');
  });

  it('keeps one-off fees with the rent, because they are the landlord’s too', () => {
    const withFees = { ...sunrise, received: 15000, fees: 1000 };
    const lines = linesFor(withFees, new Set<Part>(['services']));
    expect(lines.at(-1)).toMatchObject({ label: 'Rent and one-off fees', value: 'KES 13,000' });
  });

  it('can end below zero when repairs cost more than came in', () => {
    const lines = linesFor({ ...palm, repairs: 10000 }, new Set<Part>(['repairs']));
    expect(lines.at(-1)?.value).toBe('− KES 1,000');
  });

  it('adds several properties up', () => {
    expect(addUp([sunrise, palm])).toMatchObject({ received: 23000, rent: 21000, deposits: 12000 });
  });

  it('knows the last day of every month', () => {
    expect(daysOf('2027-02')).toEqual(['2027-02-01', '2027-02-28']);
    expect(daysOf('2028-02')[1]).toBe('2028-02-29');
    expect(daysOf('2026-12')[1]).toBe('2026-12-31');
  });
});

describe('the page', () => {
  beforeEach(() => {
    routes['GET /me'] = { user, memberships: [{ ...caretaker, role: 'property_manager' }] };
    routes['GET /reports/received'] = { properties: [palm, sunrise] };
  });
  const paper = () => screen.findByRole('article', { name: 'Report' });
  const tick = async (name: string | RegExp) =>
    userEvent.click(await screen.findByRole('checkbox', { name }));

  it('shows only what was received, per property and in total, until more is ticked', async () => {
    open('/reports');
    const report = within(await paper());
    expect(report.getByText('Acme Homes')).toBeTruthy();
    expect(report.getByText('Grand total, 2 properties')).toBeTruthy();
    expect(report.getByText('KES 23,000')).toBeTruthy();
    expect(report.getByText(/^Made by Carol Njeri/)).toBeTruthy();
    expect(report.queryByText('Tom Mwangi')).toBeNull();
    expect(report.queryByText('Still to be paid')).toBeNull();

    await tick('Who paid');
    await tick('Still to be paid');
    expect(report.getByText('Tom Mwangi')).toBeTruthy();
    expect(report.getByText('No payments.')).toBeTruthy();
    expect(report.getAllByText('Still to be paid')).toHaveLength(3);
  });

  it('leaves a property out, and then needs no grand total', async () => {
    open('/reports');
    const report = within(await paper());
    await tick('Palm Court');
    expect(report.queryByText('Palm Court')).toBeNull();
    expect(report.queryByText(/^Grand total/)).toBeNull();

    await tick('Sunrise');
    expect(screen.getByText('Tick at least one property.')).toBeTruthy();
    const print = screen.getByRole<HTMLButtonElement>('button', { name: 'Print or save as PDF' });
    expect(print.disabled).toBe(true);
  });

  it('can be about the days between two dates', async () => {
    open('/reports');
    await paper();
    await userEvent.selectOptions(screen.getByLabelText('Money received in'), 'dates');
    const asked = () => requests.filter(({ key }) => key === 'GET /reports/received').length;
    fireEvent.change(screen.getByLabelText('First day'), { target: { value: '2027-01-10' } });
    fireEvent.change(screen.getByLabelText('Last day'), { target: { value: '2027-01-20' } });
    expect(await screen.findByText('Rent in, 10 Jan 2027 to 20 Jan 2027')).toBeTruthy();

    const before = asked();
    fireEvent.change(screen.getByLabelText('Last day'), { target: { value: '2027-01-01' } });
    expect(screen.getByText('The last day is before the first day.')).toBeTruthy();
    expect(asked()).toBe(before);
  });

  it('opens the print window', async () => {
    const print = vi.fn();
    vi.stubGlobal('print', print);
    open('/reports');
    await paper();
    await userEvent.click(screen.getByRole('button', { name: 'Print or save as PDF' }));
    expect(print).toHaveBeenCalledOnce();
  });
});
