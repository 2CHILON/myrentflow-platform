import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { today } from '../src/lib/format';
import { menuFor } from '../src/layout/menu';
import { caretaker, open, requests, routes, user } from './pretend-api';

const payment = {
  id: 'p1',
  tenancyId: 't1',
  method: 'mpesa',
  amount: 12000,
  status: 'reported',
  failureReason: null,
  createdAt: '2027-01-03T10:00:00.000Z',
  reportedCode: 'TLJ7ABC123',
  handledBy: null,
  reversal: null,
  receipt: null,
};
const repair = {
  id: 'r1',
  propertyId: 'h1',
  unitId: 'u101',
  title: 'Leaking tap',
  description: 'It drips all night',
  status: 'open',
  reportedBy: 'Tom Mwangi',
  createdAt: '2027-01-03T10:00:00.000Z',
  resolution: null,
  closedAt: null,
  images: [],
  mayAddPhotos: true,
  comments: [],
  costs: { estimated: 2500, approved: 0, approvedBy: null, needsApproval: true, final: null },
};
const moveOut = {
  id: 'o1',
  tenancyId: 't1',
  status: 'requested',
  moveOutDate: '2027-01-10',
  noticeDays: 30,
  reason: 'New job',
  cancelReason: null,
  requestedBy: 'Tom Mwangi',
};
const settling = {
  ...moveOut,
  status: 'settling',
  refundTo: { method: 'mpesa', phone: '254712000004' },
  refund: null,
  settlement: {
    lines: [
      { label: 'Deposit', amount: 12000 },
      { label: 'Wall switches', amount: -5000 },
    ],
    refund: 7000,
    stillOwed: 0,
    depositAssumed: false,
    deductions: [{ reason: 'Wall switches', amount: 5000 }],
  },
};

const as = (role: string) => {
  routes['GET /me'] = { user, memberships: [{ ...caretaker, role }] };
};
const sent = (key: string) => requests.filter((request) => request.key === key);
const press = async (name: string | RegExp) =>
  userEvent.click(await screen.findByRole('button', { name }));
/** Opens what is hidden behind a line of text. */
const reveal = async (text: string) => userEvent.click(await screen.findByText(text));

beforeEach(() => {
  as('landlord');
  Object.assign(routes, {
    'GET /properties': {
      properties: [{ id: 'h1', name: 'Sunrise', location: { city: 'Nairobi' }, images: [] }],
    },
    'GET /properties/h1/units': {
      units: [
        { id: 'u101', doorNumber: '101', status: 'occupied' },
        { id: 'u102', doorNumber: '102', status: 'vacant' },
      ],
    },
    'GET /tenancies': {
      tenancies: [
        {
          id: 't1',
          propertyId: 'h1',
          unitId: 'u101',
          startDate: '2025-03-01',
          terms: { rentAmount: 12000, depositAmount: 12000, serviceCharge: 500 },
          status: 'active',
          moveOutDate: null,
          vacatedAt: null,
          doorNumber: '101',
          tenant: { name: 'Tom Mwangi', email: 'tom@demo.test', phone: '0712000004' },
        },
      ],
    },
    'GET /balances': { owed: 0, overdue: 0, balances: [] },
  });
});

describe('home', () => {
  it('shows what is waiting, and only what this role can decide', async () => {
    routes['GET /payments'] = { payments: [payment] };
    routes['GET /repairs'] = { repairs: [repair] };
    routes['GET /move-outs'] = { moveOuts: [moveOut] };
    as('caretaker');
    open();
    expect(await screen.findByRole('link', { name: 'Payments to confirm 1' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Open repairs 1' })).toBeTruthy();
    expect(screen.queryByText('Repair costs to approve')).toBeNull();
    expect(screen.queryByText('Early move-outs to answer')).toBeNull();
  });
});

describe('payments', () => {
  it('confirms a reported payment after showing the code and the amount', async () => {
    routes['GET /payments/p1'] = { payment };
    routes['POST /payments/p1/confirm'] = { payment };
    open('/payments/p1');
    expect(await screen.findByText('Tom Mwangi, Sunrise, 101')).toBeTruthy();
    expect(screen.getAllByText('TLJ7ABC123')).toHaveLength(2);
    routes['GET /payments/p1'] = { payment: { ...payment, status: 'confirmed' } };
    await press('Yes, it arrived');
    expect(await screen.findByText('Paid')).toBeTruthy();
    expect(sent('POST /payments/p1/confirm')).toHaveLength(1);
  });

  it('rejects one with a reason', async () => {
    routes['GET /payments/p1'] = { payment };
    routes['POST /payments/p1/reject'] = { payment };
    open('/payments/p1');
    await reveal('No, or the amount is different');
    await userEvent.type(screen.getByLabelText('Reason'), 'Not on our statement');
    await press('Reject');
    await waitFor(() =>
      expect(sent('POST /payments/p1/reject')[0]?.body).toEqual({ reason: 'Not on our statement' }),
    );
  });

  it('offers to undo only what a person confirmed, not what M-Pesa did', async () => {
    routes['GET /payments/p1'] = { payment: { ...payment, status: 'confirmed' } };
    open('/payments/p1');
    expect(await screen.findByText('Paid')).toBeTruthy();
    expect(screen.queryByText('Confirmed by mistake?')).toBeNull();
  });

  it('records a payment for the tenant it was opened from', async () => {
    routes['POST /payments/records'] = { payment };
    routes['GET /payments/p1'] = { payment };
    open('/payments/new?tenant=t1');
    await userEvent.type(await screen.findByLabelText('M-Pesa code'), 'TLJ7ABC123');
    await userEvent.type(screen.getByLabelText('Amount (KES)'), '12000');
    await press('Record payment');
    await waitFor(() =>
      expect(sent('POST /payments/records')[0]?.body).toEqual({
        ...{ tenancyId: 't1', mpesaCode: 'TLJ7ABC123', amount: 12000, paidOn: today() },
      }),
    );
  });
});

describe('repairs', () => {
  it('lets a landlord approve exactly the estimate on the screen', async () => {
    routes['GET /repairs/r1'] = { repair };
    routes['POST /repairs/r1/approve'] = { repair };
    open('/repairs/r1');
    await press('Approve KES 2,500');
    await waitFor(() =>
      expect(sent('POST /repairs/r1/approve')[0]?.body).toEqual({ amount: 2500 }),
    );
  });

  it('tells a caretaker to wait for the approval', async () => {
    as('caretaker');
    routes['GET /repairs/r1'] = { repair };
    open('/repairs/r1');
    expect(await screen.findByText(/once the landlord approves/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Approve/ })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Start the work' })).toBeNull();
    expect(screen.queryByText('Delete this repair')).toBeNull();
  });

  it('reports one for a shared area', async () => {
    routes['POST /repairs'] = { repair };
    routes['GET /repairs/r1'] = { repair };
    open('/repairs/new');
    await userEvent.type(await screen.findByLabelText('What is broken?'), 'Dark stairs');
    await userEvent.type(screen.getByLabelText(/Tell us more/), 'The lamp is broken');
    await press('Send');
    await waitFor(() =>
      expect(sent('POST /repairs')[0]?.body).toEqual({
        ...{ title: 'Dark stairs', description: 'The lamp is broken', propertyId: 'h1' },
      }),
    );
  });
});

describe('tenants', () => {
  it('finds a tenant, and ends the tenancy with a reason', async () => {
    routes['GET /tenancies/t1/bills'] = {
      ...{ owed: 0, overdue: 0, credit: 0, awaitingConfirmation: 0, charges: [] },
    };
    routes['POST /move-outs/by-staff'] = { moveOut };
    routes['GET /move-outs/o1'] = { moveOut };
    open('/tenants');
    const search = await screen.findByLabelText('Search');
    await userEvent.type(search, 'nobody');
    expect(screen.getByText('No tenants found.')).toBeTruthy();
    await userEvent.clear(search);
    await userEvent.type(search, 'tom');
    await userEvent.click(screen.getByRole('link', { name: /Tom Mwangi/ }));

    await reveal('End this tenancy');
    const date = screen.getByLabelText('Last day');
    await userEvent.type(date, today(40));
    await userEvent.type(screen.getByLabelText('Reason'), 'Told us in person');
    await press('End tenancy');
    expect(await screen.findByText('Needs an answer')).toBeTruthy();
    expect(sent('POST /move-outs/by-staff')[0]?.body).toEqual({
      ...{ tenancyId: 't1', moveOutDate: today(40), reason: 'Told us in person' },
    });
  });
});

describe('meters', () => {
  it('saves a reading, says what was billed, and can take it back', async () => {
    const reading = { id: 'm9', unitId: 'u101', type: 'water', value: 112.5, usage: 12.5 };
    routes['POST /meters/u101/readings'] = {
      reading: { ...reading, readAt: today(), billed: true, voided: null },
    };
    routes['POST /meters/readings/m9/void'] = { reading };
    const before = { ...reading, value: 100, readAt: '2027-01-05', billed: false, voided: null };
    routes['GET /meters'] = {
      utilities: { waterRate: 150, electricityRate: 25.5, garbageFee: 300 },
      units: [{ id: 'u101', doorNumber: '101', water: before, electricity: null }],
    };
    as('caretaker');
    open('/meters');
    expect(await screen.findByText(/Water: 100 on 5 Jan 2027/)).toBeTruthy();
    await screen.findByRole('option', { name: '102 (empty)' });
    await userEvent.selectOptions(screen.getByLabelText('Unit'), 'u101');
    await userEvent.type(screen.getByLabelText('Number on the meter'), '112.5');
    await press('Save reading');
    expect(await screen.findByText(/12.5 units used; the tenant has the bill/)).toBeTruthy();
    expect(sent('POST /meters/u101/readings')[0]?.body).toEqual({
      ...{ type: 'water', value: 112.5, readAt: today(), meterReplaced: false },
    });

    await reveal('Wrong number?');
    await userEvent.type(screen.getByLabelText('Reason'), 'Typed it wrong');
    await press('Take this reading back');
    await waitFor(() => expect(screen.queryByText(/units used/)).toBeNull());
  });
});

describe('moving out', () => {
  it('lets a landlord accept an early date, and a caretaker only look', async () => {
    routes['GET /move-outs/o1'] = { moveOut };
    routes['POST /move-outs/o1/approve'] = { moveOut };
    open('/move-outs/o1');
    await press('Accept 10 Jan 2027');
    await waitFor(() => expect(sent('POST /move-outs/o1/approve')).toHaveLength(1));
  });

  it('shows a caretaker no buttons and no money', async () => {
    as('caretaker');
    routes['GET /move-outs/o1'] = { moveOut: { ...moveOut, status: 'settling' } };
    open('/move-outs/o1');
    expect(await screen.findByText('Deposit to settle')).toBeTruthy();
    expect(within(screen.getByRole('main')).queryAllByRole('button')).toHaveLength(0);
    expect(within(screen.getByRole('main')).queryByText(/KES/)).toBeNull();
  });

  it('adds a deduction to those already there', async () => {
    routes['GET /move-outs/o1'] = { moveOut: settling };
    routes['PUT /move-outs/o1/deductions'] = { moveOut: settling };
    open('/move-outs/o1');
    await press('Add a deduction');
    await userEvent.type(screen.getAllByLabelText('What for?')[1]!, 'Broken door');
    await userEvent.type(screen.getAllByLabelText('Amount (KES)')[1]!, '1500');
    await press('Save and tell the tenant');
    await waitFor(() =>
      expect(sent('PUT /move-outs/o1/deductions')[0]?.body).toEqual({
        deductions: [
          { reason: 'Wall switches', amount: 5000 },
          { reason: 'Broken door', amount: 1500 },
        ],
      }),
    );
  });

  it('records the refund with the amount from the breakdown', async () => {
    routes['GET /move-outs/o1'] = { moveOut: settling };
    routes['POST /move-outs/o1/complete'] = { moveOut: settling };
    open('/move-outs/o1');
    await userEvent.type(await screen.findByLabelText('Transaction code'), 'TLJ7REFUND');
    await press('I have paid KES 7,000');
    await waitFor(() =>
      expect(sent('POST /move-outs/o1/complete')[0]?.body).toEqual({
        ...{ amount: 7000, method: 'mpesa', transactionCode: 'TLJ7REFUND', paidOn: today() },
      }),
    );
  });
});

describe('staff', () => {
  const person = (id: string, name: string, role: string, propertyIds: string[]) => ({
    ...{ id, role, propertyIds, isYou: role === 'property_manager' },
    user: { name, email: `${id}@demo.test`, phone: null },
  });
  const mary = person('s1', 'Mary Wanjiru', 'property_manager', []);
  const carol = person('s2', 'Carol Njeri', 'caretaker', ['h1']);
  const of = async (name: string) => within(await screen.findByRole('listitem', { name }));

  beforeEach(() => {
    as('property_manager');
    routes['GET /staff'] = { staff: [carol, mary] };
    routes['GET /properties'] = {
      properties: [
        { id: 'h1', name: 'Sunrise', location: { city: 'Nairobi' }, images: [] },
        { id: 'h2', name: 'Palm Court', location: { city: 'Mombasa' }, images: [] },
      ],
    };
  });

  it('gives someone a second property, but never none', async () => {
    routes['PUT /staff/s2/properties'] = { member: carol };
    open('/staff');
    const row = await of('Carol Njeri');
    await userEvent.click(row.getByText('Change properties'));
    await userEvent.click(row.getByLabelText('Sunrise'));
    await userEvent.click(row.getByRole('button', { name: 'Save properties' }));
    expect(await row.findByText(/Choose at least one property/)).toBeTruthy();

    await userEvent.click(row.getByLabelText('Sunrise'));
    await userEvent.click(row.getByLabelText('Palm Court'));
    await userEvent.click(row.getByRole('button', { name: 'Save properties' }));
    expect(await screen.findByText('Saved the properties of Carol Njeri.')).toBeTruthy();
    expect(sent('PUT /staff/s2/properties').map(({ body }) => body)).toEqual([
      { propertyIds: ['h1', 'h2'] },
    ]);
  });

  it('removes someone, but offers no way to remove yourself', async () => {
    routes['DELETE /staff/s2'] = null;
    open('/staff');
    const row = await of('Carol Njeri');
    expect((await of('Mary Wanjiru')).queryByText('Remove')).toBeNull();
    await userEvent.click(row.getByText('Remove'));
    routes['GET /staff'] = { staff: [mary] };
    await userEvent.click(row.getByRole('button', { name: 'Remove Carol Njeri' }));
    expect(await screen.findByText('Removed Carol Njeri.')).toBeTruthy();
    await waitFor(() => expect(screen.queryByRole('listitem', { name: 'Carol Njeri' })).toBeNull());
  });

  it('is only for property managers', async () => {
    as('landlord');
    open('/staff');
    expect(await screen.findByRole('heading', { name: /^Hello/ })).toBeTruthy();
    expect(sent('GET /staff')).toHaveLength(0);
  });
});

describe('reports', () => {
  it('shows expected and collected rent, repair costs and refunds', async () => {
    const money = (expected: number, collected: number) => ({
      ...{ expected, collected, outstanding: expected - collected },
    });
    const figures = {
      rent: money(24000, 12000),
      serviceCharge: money(1000, 500),
      utilities: money(600, 300),
      fees: money(0, 0),
      total: money(25600, 12800),
      deposits: money(0, 0),
    };
    const costs = { repairs: 1, cost: 2500 };
    routes['GET /reports/rent'] = {
      totals: figures,
      properties: [{ id: 'h1', name: 'Sunrise', ...figures }],
    };
    routes['GET /reports/repairs'] = {
      totals: costs,
      properties: [{ id: 'h1', name: 'Sunrise', ...costs }],
    };
    routes['GET /reports/refunds'] = {
      totals: { moveOuts: 0, deposits: 0, deductions: 0, refunded: 0 },
      refunds: [],
    };
    open('/reports');
    expect(await screen.findByText('KES 12,800 paid, KES 12,800 still to be paid')).toBeTruthy();
    expect(await screen.findByText('Sunrise (1 closed)')).toBeTruthy();
    expect(await screen.findByText('None this month.')).toBeTruthy();
  });

  it('sends a caretaker who types the address back home', async () => {
    as('caretaker');
    open('/reports');
    expect(await screen.findByRole('heading', { name: /^Hello/ })).toBeTruthy();
    expect(requests.some(({ key }) => key.startsWith('GET /reports'))).toBe(false);
  });

  it('is only in the menu of landlords and property managers', () => {
    const labels = (role: 'caretaker' | 'landlord' | 'tenant') =>
      menuFor(role).map(({ label }) => label);
    expect(labels('landlord')).toContain('Reports');
    expect(labels('caretaker')).not.toContain('Reports');
    expect(labels('tenant')).toEqual([
      'Home',
      'Bills',
      'Meters',
      'Repairs',
      'Calendar',
      'Notifications',
    ]);
  });
});
