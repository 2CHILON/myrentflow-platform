import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../src/app';
import { menuFor } from '../src/layout/menu';
import { SessionProvider } from '../src/session/session';

const user = { id: 'u1', name: 'Carol Njeri', email: 'carol@demo.test', phone: null };
const membership = (id: string, role: string, name: string) => ({
  id,
  role,
  organization: { id: `org-${id}`, name },
});
const caretaker = membership('m1', 'caretaker', 'Acme Homes');
const tenant = membership('m2', 'tenant', 'Palm Homes');

/** A pretend API: answers by "METHOD /path", and 404 for anything else. */
type Routes = Record<string, unknown>;
let routes: Routes;
let requests: { key: string; membership: string | undefined }[];

beforeEach(() => {
  requests = [];
  routes = {
    'POST /auth/refresh': { accessToken: 'token' },
    'POST /auth/logout': null,
    'GET /me': { user, memberships: [caretaker] },
    'GET /me/invitations': { invitations: [] },
    'GET /me/notifications': { unread: 3, notifications: [], next: null },
    'GET /stats/occupancy': {
      totals: { units: 12, filled: 2, vacant: 10, soonEmpty: 1, occupancyPercent: 17, tenants: 2 },
      properties: [],
    },
    'GET /me/home': {
      tenancy: { status: 'active', startDate: '2024-06-01', moveOutDate: null, vacatedAt: null },
      property: { name: 'Palm Court', location: { city: 'Mombasa' } },
      unit: { doorNumber: '101' },
    },
    'GET /me/bills': { owed: 9000, credit: 0 },
  };
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    const key = `${init.method} ${new URL(url).pathname}`;
    const headers = init.headers as Record<string, string>;
    requests.push({ key, membership: headers['X-Membership-Id'] });
    const body = routes[key];
    if (body instanceof Response) return body.clone();
    if (body === undefined) return new Response('{}', { status: 404 });
    return body === null ? new Response(null, { status: 204 }) : Response.json(body);
  });
});

const signedOut = () => {
  routes['POST /auth/refresh'] = Response.json({}, { status: 401 });
};

function open(path = '/') {
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <MemoryRouter initialEntries={[path]}>
        <SessionProvider>
          <App />
        </SessionProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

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
    routes['GET /me/notifications/settings'] = { emails: { repairs: true } };
    open('/settings');
    await userEvent.click(await screen.findByRole('button', { name: 'Log out' }));
    expect(await screen.findByRole('heading', { name: 'Log in' })).toBeTruthy();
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
          terms: { rentAmount: 12000, depositAmount: 12000, serviceCharge: 500 },
        },
      ],
    };
    open();
    expect(await screen.findByText('Your new home: Sunrise, 302')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Accept' })).toBeTruthy();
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
