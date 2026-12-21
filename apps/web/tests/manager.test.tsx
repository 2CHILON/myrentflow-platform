import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { caretaker, open, requests, routes, user } from './pretend-api';

const as = (role: string) => {
  routes['GET /me'] = { user, memberships: [{ ...caretaker, role }] };
};
const sent = (key: string) =>
  requests.filter((request) => request.key === key).map(({ body }) => body);
const own = (amount: number, custom = false) => ({ amount, custom });
const unit = (id: string, doorNumber: string, status: string, position: number) => ({
  id,
  propertyId: 'h1',
  doorNumber,
  floor: 0,
  position,
  status,
  rent: own(12000),
  deposit: own(12000),
  serviceCharge: own(500),
});
const sunrise = {
  id: 'h1',
  name: 'Sunrise',
  location: { address: 'Ngong Road', city: 'Nairobi' },
  building: { floors: 1, unitsPerFloor: 2 },
  defaults: { rentAmount: 12000, depositAmount: 12000, serviceCharge: 500 },
  utilities: { waterRate: 150, electricityRate: 25.5, garbageFee: 300 },
  rentDueDay: 5,
  noticeDays: 30,
  images: [],
};
const tom = {
  id: 't1',
  propertyId: 'h1',
  unitId: 'u101',
  startDate: '2025-03-01',
  terms: { rentAmount: 12000, depositAmount: 12000, serviceCharge: 500 },
  status: 'active',
  moveOutDate: null,
  vacatedAt: null,
  doorNumber: '101',
  tenant: { name: 'Tom Mwangi', email: 'tom@demo.test', phone: null },
};
const fill = async (label: string | RegExp, text: string) => {
  const field = await screen.findByLabelText(label);
  await userEvent.clear(field);
  await userEvent.type(field, text);
};
const press = (name: string) => userEvent.click(screen.getByRole('button', { name }));

beforeEach(() => {
  as('property_manager');
  routes['GET /properties'] = { properties: [sunrise] };
  routes['GET /properties/h1/units'] = {
    units: [unit('u101', '101', 'occupied', 1), unit('u102', '102', 'vacant', 2)],
  };
  routes['GET /tenancies'] = { tenancies: [tom] };
});

describe('properties', () => {
  it('creates a building with the chosen door numbers', async () => {
    routes['POST /properties'] = { property: sunrise };
    open('/properties/new');
    await fill('Floors', '3');
    await fill('Units per floor', '4');
    await userEvent.selectOptions(screen.getByLabelText('Door numbers'), 'ground');
    expect(screen.getByText(/12 units, from G-01 to 2-04/)).toBeTruthy();
    await fill('Name', 'Sunrise');
    await fill('Town or city', 'Nairobi');
    await fill('Rent per month', '12000');
    await fill('Deposit', '12000');
    await fill('Electricity, per unit', '25.5');
    await press('Create property');

    expect(await screen.findByRole('heading', { name: 'Sunrise' })).toBeTruthy();
    expect(sent('POST /properties')).toEqual([
      {
        name: 'Sunrise',
        location: { city: 'Nairobi' },
        building: { floors: 3, unitsPerFloor: 4 },
        numbering: { template: '{floor}-{unit:02}', floorLabels: ['G', '1', '2'] },
        defaults: { rentAmount: 12000, depositAmount: 12000, serviceCharge: 0 },
        utilities: { waterRate: 0, electricityRate: 25.5, garbageFee: 0 },
        rentDueDay: 5,
        noticeDays: 30,
      },
    ]);
  });

  it('changes a property', async () => {
    routes['PATCH /properties/h1'] = { property: sunrise };
    open('/properties/h1');
    await userEvent.click(await screen.findByText('Change this property'));
    await fill('Rent per month', '13000');
    await press('Save property');
    expect(await screen.findByText('Saved.')).toBeTruthy();
    expect(sent('PATCH /properties/h1')).toMatchObject([
      { name: 'Sunrise', defaults: { rentAmount: 13000 }, utilities: { waterRate: 150 } },
    ]);
  });

  it('still lists every unit in a browser without 3D', async () => {
    open('/properties/h1');
    expect(await screen.findByText(/3D view does not work in this browser/)).toBeTruthy();
    expect(screen.getByText('Filled: 1')).toBeTruthy();
    expect(screen.getByRole('link', { name: /101\s*Filled/ }).getAttribute('href')).toBe(
      '/properties/h1/units/u101',
    );
  });

  it('shows landlords the building but nothing to change, and caretakers only the list', async () => {
    as('landlord');
    open('/properties/h1');
    expect(await screen.findByRole('heading', { name: 'Building' })).toBeTruthy();
    expect(screen.queryByText('Change this property')).toBeNull();
  });

  it('leaves the 3D building out for caretakers', async () => {
    as('caretaker');
    open('/properties/h1');
    expect(await screen.findByRole('heading', { name: 'Units' })).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Building' })).toBeNull();
  });
});

describe('one unit', () => {
  it('renames it and gives it a rent of its own, leaving the rest as it was', async () => {
    routes['PATCH /units/u102'] = { unit: unit('u102', 'G-02', 'vacant', 2) };
    open('/properties/h1/units/u102');
    await fill('Door number', 'G-02');
    await fill('Rent per month', '15000');
    await press('Save unit');
    expect(await screen.findByText('Saved.')).toBeTruthy();
    expect(sent('PATCH /units/u102')).toEqual([
      { doorNumber: 'G-02', rentAmount: 15000, depositAmount: null, serviceCharge: null },
    ]);
  });

  it('leads to the tenant of a filled unit', async () => {
    open('/properties/h1/units/u101');
    const link = await screen.findByRole('link', { name: 'Tom Mwangi' });
    expect(link.getAttribute('href')).toBe('/tenants/t1');
    expect(screen.queryByRole('link', { name: 'Invite a tenant' })).toBeNull();
  });
});

describe('invitations', () => {
  it('invites a tenant to an empty unit, with the amounts of that unit, a due day and fees', async () => {
    routes['POST /invitations/tenants'] = { invitation: {} };
    routes['GET /invitations'] = { invitations: [] };
    open('/properties/h1/units/u102');
    await userEvent.click(await screen.findByRole('link', { name: 'Invite a tenant' }));
    expect(await screen.findByRole('option', { name: '102' })).toBeTruthy();
    expect(screen.queryByRole('option', { name: '101' })).toBeNull(); // someone lives there
    await fill('Their email', 'new@demo.test');
    await fill('Rent per month', '11000');
    await fill('First day', '2027-01-30');
    expect((screen.getByLabelText('Rent due on day') as HTMLInputElement).value).toBe('28');
    await fill('Rent due on day', '10');
    await userEvent.click(screen.getByRole('button', { name: 'Add a fee' }));
    await fill('Fee 1', 'Key fee');
    await fill('Amount', '1000');
    await press('Send invitation');

    expect(await screen.findByText('Invitation sent to new@demo.test.')).toBeTruthy();
    expect(sent('POST /invitations/tenants')).toEqual([
      {
        email: 'new@demo.test',
        unitId: 'u102',
        startDate: '2027-01-30',
        rentAmount: 11000,
        depositAmount: 12000,
        serviceCharge: 500,
        rentDueDay: 10,
        fees: [{ label: 'Key fee', amount: 1000 }],
      },
    ]);
  });

  it('invites a caretaker for chosen properties only', async () => {
    routes['POST /invitations/staff'] = { invitation: {} };
    routes['GET /invitations'] = { invitations: [] };
    open('/invitations/new');
    await userEvent.selectOptions(await screen.findByLabelText('Who is it?'), 'caretaker');
    await fill('Their email', 'joe@demo.test');
    await press('Send invitation');
    expect(await screen.findByText('Choose at least one property.')).toBeTruthy();
    await userEvent.click(screen.getByLabelText('Sunrise'));
    await press('Send invitation');
    expect(await screen.findByText('Invitation sent to joe@demo.test.')).toBeTruthy();
    expect(sent('POST /invitations/staff')).toEqual([
      { email: 'joe@demo.test', role: 'caretaker', propertyIds: ['h1'] },
    ]);
  });

  it('cancels an open invitation, not an answered one', async () => {
    const invitation = {
      id: 'i1',
      email: 'ian@demo.test',
      role: 'tenant',
      propertyIds: ['h1'],
      unitId: 'u102',
      startDate: '2027-01-01',
      status: 'pending',
      expiresAt: '2027-01-10',
    };
    const declined = { ...invitation, id: 'i2', email: 'zoe@demo.test', status: 'declined' };
    routes['GET /invitations'] = { invitations: [invitation, declined] };
    routes['DELETE /invitations/i1'] = null;
    open('/invitations');
    const ian = within(await screen.findByRole('listitem', { name: 'ian@demo.test' }));
    const zoe = within(screen.getByRole('listitem', { name: 'zoe@demo.test' }));
    expect(zoe.queryByText('Cancel')).toBeNull();
    await userEvent.click(ian.getByText('Cancel'));
    await userEvent.click(ian.getByRole('button', { name: 'Cancel this invitation' }));
    await waitFor(() => expect(sent('DELETE /invitations/i1')).toHaveLength(1));
  });

  it('lets landlords invite tenants only', async () => {
    as('landlord');
    open('/invitations/new');
    expect(await screen.findByRole('heading', { name: 'Invite a tenant' })).toBeTruthy();
    expect(screen.queryByLabelText('Who is it?')).toBeNull();
  });
});

describe('payment accounts', () => {
  const account = {
    id: 'a1',
    propertyId: null,
    kind: 'till',
    number: '555111',
    storeNumber: '700700',
    mode: 'needs_test',
  };

  it('saves a Till with keys, and forgets the keys afterwards', async () => {
    routes['GET /payment-accounts'] = { accounts: [] };
    routes['PUT /payment-accounts'] = { account };
    open('/payment-accounts');
    await userEvent.selectOptions(await screen.findByLabelText('For'), 'Sunrise');
    await userEvent.selectOptions(screen.getByLabelText('Kind'), 'till');
    await fill('Till number', '555111');
    await userEvent.click(screen.getByLabelText(/Automatic payments/));
    await fill('Store number', '700700');
    await fill('Consumer key', 'key');
    await fill('Consumer secret', 'secret');
    await fill('Passkey', 'pass');
    expect(screen.getByLabelText('Passkey').getAttribute('type')).toBe('password');
    await press('Save account');

    expect(await screen.findByText('Saved Till 555111.')).toBeTruthy();
    expect(screen.queryByLabelText('Passkey')).toBeNull();
    expect(sent('PUT /payment-accounts')).toEqual([
      {
        propertyId: 'h1',
        kind: 'till',
        number: '555111',
        storeNumber: '700700',
        keys: { consumerKey: 'key', consumerSecret: 'secret', passkey: 'pass' },
      },
    ]);
  });

  it('tests the keys with KES 1 and shows when it did not work', async () => {
    routes['GET /payment-accounts'] = { accounts: [account] };
    routes['POST /payment-accounts/a1/test'] = { test: 'pending' };
    routes['POST /payment-accounts/a1/test/result'] = { test: 'failed', reason: 'Wrong PIN' };
    open('/payment-accounts');
    await screen.findByText('Test needed');
    await press('Send the KES 1 test');
    expect(await screen.findByText(/Wrong PIN/)).toBeTruthy();

    routes['POST /payment-accounts/a1/test/result'] = { test: 'paid', reason: null };
    routes['GET /payment-accounts'] = { accounts: [{ ...account, mode: 'automatic' }] };
    await press('Send the KES 1 test');
    expect(await screen.findByText('Automatic')).toBeTruthy();
  });

  it('is only for property managers', async () => {
    as('landlord');
    open('/payment-accounts');
    expect(await screen.findByRole('heading', { name: /^Hello/ })).toBeTruthy();
    expect(sent('GET /payment-accounts')).toHaveLength(0);
  });
});

describe('what a tenant pays', () => {
  const bills = { owed: 0, overdue: 0, credit: 0, awaitingConfirmation: 0, charges: [] };

  it('is changed by the property manager', async () => {
    routes['GET /tenancies/t1/bills'] = bills;
    routes['PATCH /tenancies/t1/terms'] = { tenancy: tom };
    open('/tenants/t1');
    await userEvent.click(await screen.findByText('Change what they pay'));
    await fill('Rent per month', '13000');
    await press('Save amounts');
    expect(await screen.findByText(/^Saved/)).toBeTruthy();
    expect(sent('PATCH /tenancies/t1/terms')).toEqual([
      { rentAmount: 13000, depositAmount: 12000, serviceCharge: 500 },
    ]);
  });

  it('cannot be changed by a landlord', async () => {
    as('landlord');
    routes['GET /tenancies/t1/bills'] = bills;
    open('/tenants/t1');
    await screen.findByRole('heading', { name: 'Tom Mwangi' });
    expect(screen.queryByText('Change what they pay')).toBeNull();
  });
});
