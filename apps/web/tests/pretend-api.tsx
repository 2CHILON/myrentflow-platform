import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { beforeEach, vi } from 'vitest';
import { App } from '../src/app';
import { SessionProvider } from '../src/session/session';

export const user = {
  id: 'u1',
  name: 'Carol Njeri',
  email: 'carol@demo.test',
  phone: '0712000003',
};
const membership = (id: string, role: string, name: string) => ({
  id,
  role,
  organization: { id: `org-${id}`, name },
});
export const caretaker = membership('m1', 'caretaker', 'Acme Homes');
export const tenant = membership('m2', 'tenant', 'Palm Homes');

/** A pretend API: answers by "METHOD /path", and 404 for anything else. Tests change it. */
export const routes: Record<string, unknown> = {};
/** Everything the app asked for, in order. */
export const requests: { key: string; membership: string | undefined; body: unknown }[] = [];

const defaults = () => ({
  'POST /auth/refresh': { accessToken: 'token' },
  'POST /auth/logout': null,
  'GET /me': { user, memberships: [caretaker] },
  'GET /me/invitations': { invitations: [] },
  'GET /me/notifications': { unread: 3, notifications: [], next: null },
  'GET /stats/occupancy': {
    totals: { units: 12, filled: 2, vacant: 10, soonEmpty: 1, occupancyPercent: 17, tenants: 2 },
    properties: [],
    growth: [],
  },
  'GET /me/home': {
    tenancy: { status: 'active', startDate: '2024-06-01', moveOutDate: null, vacatedAt: null },
    property: { name: 'Palm Court', location: { city: 'Mombasa' }, noticeDays: 30 },
    rentDueDay: 5,
    firstPayment: null,
    unit: { doorNumber: '101' },
    images: [],
  },
  'GET /me/bills': { owed: 9000, overdue: 0, credit: 0, awaitingConfirmation: 0, charges: [] },
  'GET /payments': { payments: [] },
  'GET /repairs': { repairs: [] },
  'GET /move-outs': { moveOuts: [] },
});

beforeEach(() => {
  requests.length = 0;
  for (const key of Object.keys(routes)) delete routes[key];
  Object.assign(routes, defaults());
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    const key = `${init.method} ${new URL(url).pathname}`;
    const headers = (init.headers ?? {}) as Record<string, string>; // none for the photo bucket
    // Photos are sent as a form, everything else as JSON.
    const sent =
      typeof init.body === 'string' ? (JSON.parse(init.body) as unknown) : (init.body ?? undefined);
    requests.push({ key, membership: headers['X-Membership-Id'], body: sent });
    const body = routes[key];
    if (body instanceof Response) return body.clone();
    if (body === undefined) return new Response('{}', { status: 404 });
    return body === null ? new Response(null, { status: 204 }) : Response.json(body);
  });
});

export const signedOut = () => {
  routes['POST /auth/refresh'] = Response.json({}, { status: 401 });
};

/** Opens the whole app at an address, as a browser would. */
export function open(path = '/') {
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
