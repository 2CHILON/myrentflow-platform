import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { menuFor } from '../src/layout/menu';
import { caretaker, open, requests, routes, signedOut, tenant, user } from './pretend-api';

describe('signing in', () => {
  it('asks for the emailed code after the password', async () => {
    signedOut();
    routes['POST /auth/login'] = { mfaRequired: true, mfaTicket: 'ticket' };
    routes['POST /auth/mfa/verify'] = { accessToken: 'token' };
    open('/notifications');

    await userEvent.type(await screen.findByLabelText('Email'), 'carol@demo.test');
    await userEvent.type(screen.getByLabelText('Password'), 'some password');
    await userEvent.click(screen.getByRole('button', { name: 'Continue' }));
    await userEvent.type(await screen.findByLabelText('6-digit code'), '123456');
    await userEvent.click(screen.getByRole('button', { name: 'Log in' }));

    expect(await screen.findByText('Hello, Carol')).toBeTruthy();
  });

  it('says when the password is wrong, without ending up in a refresh loop', async () => {
    signedOut();
    routes['POST /auth/login'] = Response.json(
      { error: { code: 'INVALID_CREDENTIALS', message: 'Email or password is incorrect' } },
      { status: 401 },
    );
    open();

    await userEvent.type(await screen.findByLabelText('Email'), 'carol@demo.test');
    await userEvent.type(screen.getByLabelText('Password'), 'wrong');
    await userEvent.click(screen.getByRole('button', { name: 'Continue' }));

    expect((await screen.findByRole('alert')).textContent).toBe('Email or password is incorrect');
    expect(requests.filter(({ key }) => key === 'POST /auth/refresh')).toHaveLength(1);
  });

  it('returns to the login page after logging out', async () => {
    open();
    // Once for phones and once for computers; the screen size decides which one shows.
    const [button] = await screen.findAllByRole('button', { name: 'Log out', hidden: true });
    await userEvent.click(button!);
    expect(await screen.findByRole('heading', { name: 'Log in' })).toBeTruthy();
  });
});

describe('profile', () => {
  it('saves a new name and shows it in the menu', async () => {
    routes['GET /me/notifications/settings'] = { emails: { repairs: true } };
    routes['PATCH /me'] = {};
    open('/settings');

    const name = await screen.findByLabelText('Full name');
    await userEvent.clear(name);
    await userEvent.type(name, 'Carol Mwende');
    routes['GET /me'] = { user: { ...user, name: 'Carol Mwende' }, memberships: [caretaker] };
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect(await screen.findByText('Saved.')).toBeTruthy();
    expect(screen.getAllByText('Carol Mwende').length).toBeGreaterThan(0);
    expect(requests.find(({ key }) => key === 'PATCH /me')?.body).toEqual({
      name: 'Carol Mwende',
      phone: user.phone,
    });
  });
});

describe('workspaces', () => {
  it('opens the only one directly, with the unread count in the menu', async () => {
    open();
    expect(await screen.findByText('2 of 12')).toBeTruthy();
    await waitFor(() =>
      expect(screen.getByRole('link', { name: /Notifications/ }).textContent).toContain('3'),
    );
  });

  it('lets someone with two choose, and switch without mixing their data', async () => {
    routes['GET /me'] = { user, memberships: [caretaker, tenant] };
    open();

    await userEvent.click(await screen.findByRole('button', { name: /Palm Homes/ }));
    expect(await screen.findByText('Palm Court, 101')).toBeTruthy();
    expect(requests.find(({ key }) => key === 'GET /me/home')?.membership).toBe('m2');

    const [switcher] = screen.getAllByLabelText('Workspace');
    await userEvent.selectOptions(switcher!, 'm1');
    expect(await screen.findByText('2 of 12')).toBeTruthy();
    expect(screen.queryByText('Palm Court, 101')).toBeNull();
    expect(requests.find(({ key }) => key === 'GET /stats/occupancy')?.membership).toBe('m1');
  });

  it('shows a new person their invitation', async () => {
    routes['GET /me'] = { user, memberships: [] };
    routes['GET /me/invitations'] = {
      invitations: [
        {
          id: 'i1',
          role: 'tenant',
          organization: 'Acme Homes',
          properties: ['Sunrise'],
          doorNumber: '302',
          startDate: '2027-01-01',
          terms: { rentAmount: 12000, depositAmount: 12000, serviceCharge: 500, rentDueDay: 1 },
          firstPayment: {
            dueDate: '2027-01-01T00:00:00.000Z',
            lines: [
              { type: 'deposit', amount: 12000, items: null },
              { type: 'rent', amount: 12000, items: null },
              { type: 'service', amount: 500, items: null },
              { type: 'fees', amount: 1000, items: [{ label: 'Key fee', amount: 1000 }] },
            ],
            total: 25500,
          },
        },
      ],
    };
    open();
    expect(await screen.findByText('Your new home: Sunrise, 302')).toBeTruthy();
    expect(screen.getByText('on the 1st of every month')).toBeTruthy();
    expect(screen.getByText('Your first payment, if you accept')).toBeTruthy();
    expect(screen.getByText('Key fee: KES 1,000')).toBeTruthy();
    expect(screen.getByText('KES 25,500')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Accept' })).toBeTruthy();
  });

  it('shows a new tenant their first payment until it is paid', async () => {
    routes['GET /me'] = { user, memberships: [tenant] };
    routes['GET /me/home'] = {
      ...(routes['GET /me/home'] as object),
      firstPayment: {
        dueDate: '2027-01-01T00:00:00.000Z',
        lines: [
          { type: 'deposit', amount: 12000, amountPaid: 12000, items: null },
          { type: 'rent', amount: 12000, amountPaid: 0, items: null },
        ],
        total: 24000,
        owed: 12000,
      },
    };
    open();
    expect(await screen.findByRole('heading', { name: 'Your first payment' })).toBeTruthy();
    expect(screen.getByText('Still to pay: KES 12,000')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Pay now' })).toBeTruthy();
  });

  it('tells a former tenant that the deposit is being processed', async () => {
    routes['GET /me'] = { user, memberships: [{ ...tenant, role: 'former_tenant' }] };
    routes['GET /me/home'] = {
      ...(routes['GET /me/home'] as object),
      tenancy: {
        status: 'vacated',
        startDate: '2024-06-01',
        moveOutDate: '2027-01-31',
        vacatedAt: '2027-01-31',
      },
    };
    open();
    expect(await screen.findByText(/You vacated Palm Court, 101 on 31 Jan 2027/)).toBeTruthy();
    expect(screen.getByText('We are processing your deposit refund.')).toBeTruthy();
  });
});

describe('menuFor', () => {
  it('hides what a role may not do', () => {
    const [first] = menuFor('tenant');
    const reports = { ...first!, label: 'Reports', permission: 'report:rent' as const };
    expect(menuFor('landlord', [reports])).toHaveLength(1);
    expect(menuFor('tenant', [reports])).toHaveLength(0);
    expect(menuFor(undefined, [reports])).toHaveLength(0);
  });
});
