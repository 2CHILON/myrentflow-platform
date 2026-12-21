import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { today } from '../src/lib/format';
import { open, requests, routes, tenant, user } from './pretend-api';

const charge = {
  id: 'c1',
  type: 'rent',
  period: '2027-01',
  amount: 9000,
  amountPaid: 0,
  status: 'unpaid',
  dueDate: '2027-01-05T00:00:00.000Z',
  overdue: false,
  meter: null,
};
const payment = {
  id: 'p1',
  method: 'mpesa',
  amount: 9000,
  status: 'pending',
  failureReason: null,
  createdAt: '2027-01-03T10:00:00.000Z',
  reportedCode: null,
  receipt: null,
};
const receipt = {
  number: 'MRF-000007',
  mpesaReceipt: 'TLJ7ABC123',
  paidAt: '2027-01-03T10:01:00.000Z',
  recordedAt: '2027-01-03T10:01:00.000Z',
  recordedBy: 'M-Pesa, automatic',
  refunded: 0,
  paidFor: [{ type: 'rent', period: '2027-01', amount: 9000 }],
  credit: 0,
};
const repair = {
  id: 'r1',
  title: 'Leaking tap',
  description: 'It drips all night',
  status: 'in_progress',
  reportedBy: 'Carol Njeri',
  createdAt: '2027-01-03T10:00:00.000Z',
  resolution: null,
  closedAt: null,
  images: [],
  mayAddPhotos: true,
};
const moveOut = {
  id: 'o1',
  status: 'scheduled',
  moveOutDate: '2027-03-31',
  noticeDays: 30,
  cancelReason: null,
  requestedBy: 'Carol Njeri',
  refundTo: { method: 'mpesa', phone: '254712000003' },
  settlement: null,
  refund: null,
};

const sent = (key: string) => requests.filter((request) => request.key === key);
const press = async (name: string | RegExp) =>
  userEvent.click(await screen.findByRole('button', { name }));
const asFormerTenant = () => {
  routes['GET /me'] = { user, memberships: [{ ...tenant, role: 'former_tenant' }] };
};

beforeEach(() => {
  routes['GET /me'] = { user, memberships: [tenant] };
});

describe('bills', () => {
  it('shows what is paid, overdue and waiting in words', async () => {
    routes['GET /me/bills'] = {
      owed: 9300,
      overdue: 9000,
      credit: 0,
      awaitingConfirmation: 300,
      charges: [
        { ...charge, overdue: true },
        { ...charge, id: 'c2', type: 'deposit', status: 'paid', amountPaid: 9000 },
        {
          ...charge,
          id: 'c3',
          type: 'water',
          amount: 300,
          meter: { previous: 100, current: 102, usage: 2, rate: 150 },
        },
      ],
    };
    open('/bills');

    expect(await screen.findByText('January 2027')).toBeTruthy();
    expect(screen.getByText('Overdue')).toBeTruthy();
    expect(screen.getByText('Paid')).toBeTruthy();
    expect(screen.getByText('To pay')).toBeTruthy();
    expect(screen.getByText(/100 to 102: 2 units at KES 150/)).toBeTruthy();
    expect(screen.getByText(/You reported KES 300/)).toBeTruthy();
  });
});

describe('paying', () => {
  it('sends a request to the phone and then shows the receipt', async () => {
    routes['GET /payments/options'] = {
      mode: 'prompt',
      kind: 'paybill',
      number: '174379',
      accountNumber: '101',
    };
    routes['POST /payments'] = { payment };
    routes['GET /payments/p1'] = { payment };
    open('/pay');

    await press('Send request to my phone');
    expect(await screen.findByText('Waiting for the PIN')).toBeTruthy();
    expect(sent('POST /payments')[0]?.body).toEqual({ amount: 9000, phone: user.phone });

    routes['GET /payments/p1'] = { payment: { ...payment, status: 'confirmed', receipt } };
    expect(
      await screen.findByText('Receipt MRF-000007', undefined, { timeout: 5000 }),
    ).toBeTruthy();
    expect(screen.getByText('TLJ7ABC123')).toBeTruthy();
    expect(screen.getByText('Rent, January 2027')).toBeTruthy();
  }, 10_000);

  it('gives the Paybill number and takes the M-Pesa code', async () => {
    routes['GET /me/bills'] = {
      ...(routes['GET /me/bills'] as object),
      awaitingConfirmation: 4000,
    };
    routes['GET /payments/options'] = {
      mode: 'manual',
      kind: 'paybill',
      number: '400400',
      accountNumber: '101',
    };
    routes['POST /payments/reports'] = { payment: { ...payment, status: 'reported' } };
    routes['GET /payments/p1'] = { payment: { ...payment, status: 'reported' } };
    open('/pay');

    expect(await screen.findByText('400400')).toBeTruthy();
    await userEvent.type(screen.getByLabelText('M-Pesa code'), 'TLJ7ABC123');
    await press('I have paid');
    expect(await screen.findByText('Waiting for confirmation')).toBeTruthy();
    // 4,000 of the 9,000 was reported before and is not suggested again.
    expect(sent('POST /payments/reports')[0]?.body).toEqual({
      mpesaCode: 'TLJ7ABC123',
      amount: 5000,
      paidOn: today(),
    });
  });

  it('is not offered to someone who moved out', async () => {
    asFormerTenant();
    open('/pay');
    expect(await screen.findByRole('heading', { name: 'Bills' })).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Pay rent' })).toBeNull();
    expect(sent('GET /payments/options')).toHaveLength(0);
  });
});

describe('repairs', () => {
  it('reports a repair and adds a message', async () => {
    routes['POST /repairs'] = { repair };
    routes['GET /repairs/r1'] = { repair: { ...repair, comments: [] } };
    routes['POST /repairs/r1/comments'] = { comment: {} };
    open('/repairs/new');

    await userEvent.type(await screen.findByLabelText('What is broken?'), 'Leaking tap');
    await userEvent.type(screen.getByLabelText(/Tell us more/), 'It drips all night');
    await press('Send');
    expect(await screen.findByText('Being repaired')).toBeTruthy();
    expect(sent('POST /repairs')[0]?.body).toEqual({
      title: 'Leaking tap',
      description: 'It drips all night',
    });

    const comment = { id: 'k1', author: 'Carol Njeri', body: 'Any news?', createdAt: '2027-01-04' };
    routes['GET /repairs/r1'] = { repair: { ...repair, comments: [comment] } };
    await userEvent.type(screen.getByLabelText('Write a message'), 'Any news?');
    await press('Send message');
    await waitFor(() =>
      expect((screen.getByLabelText('Write a message') as HTMLTextAreaElement).value).toBe(''),
    );
    expect(await screen.findByText('Any news?')).toBeTruthy();
  });

  it('lets a former tenant read, but not write', async () => {
    asFormerTenant();
    routes['GET /repairs/r1'] = { repair: { ...repair, comments: [] } };
    open('/repairs/r1');
    expect(await screen.findByText('It drips all night')).toBeTruthy();
    expect(screen.queryByLabelText('Write a message')).toBeNull();
  });
});

describe('moving out', () => {
  it('gives notice, with the refund to a bank account', async () => {
    routes['GET /move-outs'] = { moveOuts: [] };
    routes['POST /move-outs'] = { moveOut };
    open('/moving-out');

    await userEvent.type(await screen.findByLabelText('Your last day'), today(45));
    await userEvent.click(screen.getByLabelText('Bank'));
    await userEvent.type(screen.getByLabelText('Bank', { selector: '[name=bankName]' }), 'Equity');
    await userEvent.type(screen.getByLabelText('Name on the account'), 'Carol Njeri');
    await userEvent.type(screen.getByLabelText('Account number'), '0123456789');
    await userEvent.click(screen.getByRole('checkbox'));
    routes['GET /move-outs'] = { moveOuts: [moveOut] };
    await press('Give notice');

    expect(await screen.findByText('Last day: 31 Mar 2027')).toBeTruthy();
    expect(sent('POST /move-outs')[0]?.body).toEqual({
      moveOutDate: today(45),
      refundTo: {
        method: 'bank',
        bankName: 'Equity',
        accountName: 'Carol Njeri',
        accountNumber: '0123456789',
      },
    });
  });

  it('shows a former tenant the deposit breakdown, and lets them change the refund', async () => {
    asFormerTenant();
    const settling = {
      ...moveOut,
      status: 'settling',
      settlement: {
        lines: [
          { label: 'Deposit', amount: 10000 },
          { label: 'Wall switches', amount: -5000 },
        ],
        refund: 5000,
        stillOwed: 0,
      },
    };
    routes['GET /move-outs'] = { moveOuts: [settling] };
    routes['PUT /move-outs/o1/refund-to'] = { moveOut: settling };
    open('/moving-out');

    expect(await screen.findByText('Wall switches')).toBeTruthy();
    expect(screen.getByText('KES -5,000')).toBeTruthy();
    await press('Change');
    const phone = screen.getByLabelText('M-Pesa phone number');
    await userEvent.clear(phone);
    await userEvent.type(phone, '0712345678');
    await press('Save');
    await screen.findByRole('button', { name: 'Change' });
    expect(sent('PUT /move-outs/o1/refund-to')[0]?.body).toEqual({
      method: 'mpesa',
      phone: '0712345678',
    });
  });
});

describe('meters', () => {
  it('shows what was used, what it cost, and where counting began', async () => {
    const meter = { previous: 100, current: 112.5, usage: 12.5, rate: 150 };
    const bill = { ...charge, type: 'water', amount: 1875, meter };
    routes['GET /me/meters'] = {
      water: {
        price: 150,
        readings: [
          { id: 'm2', value: 112.5, readAt: '2027-01-31', usage: 12.5, bill },
          { id: 'm1', value: 100, readAt: '2026-12-31', usage: null, bill: null },
        ],
      },
      electricity: { price: 0, readings: [] },
    };
    open('/meters');
    const water = within(await screen.findByRole('region', { name: 'Water' }));
    expect(water.getByText('KES 150 per unit')).toBeTruthy();
    expect(water.getByText('12.5 units used')).toBeTruthy();
    expect(water.getByText('KES 1,875')).toBeTruthy();
    expect(water.getByText('To pay')).toBeTruthy();
    expect(water.getByText('Starting number')).toBeTruthy();
    const electricity = within(screen.getByRole('region', { name: 'Electricity' }));
    expect(electricity.getByText('No readings yet')).toBeTruthy();
    expect(electricity.getByText('Not billed through MyRentFlow')).toBeTruthy();
  });
});

describe('notifications', () => {
  const notification = {
    id: 'n1',
    organizationId: tenant.organization.id,
    title: 'New comment',
    body: 'Liam wrote',
    link: { type: 'repair', id: 'r1' },
    createdAt: '2027-01-03T10:00:00.000Z',
    read: true,
  };

  it('links to the repair, but only for the home that is open', async () => {
    routes['GET /me/notifications'] = {
      unread: 0,
      notifications: [notification, { ...notification, id: 'n2', organizationId: 'other' }],
      next: null,
    };
    open('/notifications');
    expect(await screen.findAllByText('New comment')).toHaveLength(2);
    const links = screen.getAllByText('Open', { selector: 'a' });
    expect(links.map((link) => link.getAttribute('href'))).toEqual(['/repairs/r1']);
  });
});
