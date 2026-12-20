import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { caretaker, open, requests, routes, user } from './pretend-api';

const type = async (label: string, text: string) =>
  userEvent.type(await screen.findByLabelText(label), text);
const press = async (name: string) => userEvent.click(await screen.findByRole('button', { name }));
const bodyOf = (key: string) => requests.find((request) => request.key === key)?.body;

beforeEach(() => {
  routes['GET /me/notifications/settings'] = { emails: { repairs: true } };
  routes['GET /me/account/deletion'] = { blockers: [] };
});

describe('changing the email', () => {
  it('asks for the password, then for the code from the new address', async () => {
    routes['POST /me/account/email'] = { message: 'ok' };
    routes['POST /me/account/email/confirm'] = { accessToken: 'new-token' };
    open('/settings');
    await userEvent.click(await screen.findByText('Change email'));
    await type('New email', 'new@demo.test');
    await type('Your password', 'my password');
    await press('Send a code to the new email');
    await type('6-digit code', '123456');
    routes['GET /me'] = { user: { ...user, email: 'new@demo.test' }, memberships: [caretaker] };
    await press('Confirm new email');

    expect(await screen.findByText(/^Changed\./)).toBeTruthy();
    await waitFor(() => expect(screen.getByText('new@demo.test')).toBeTruthy());
    expect(bodyOf('POST /me/account/email')).toEqual({
      email: 'new@demo.test',
      password: 'my password',
    });
    expect(bodyOf('POST /me/account/email/confirm')).toEqual({
      email: 'new@demo.test',
      code: '123456',
    });
  });

  it('shows a wrong password without logging out', async () => {
    routes['POST /me/account/email'] = Response.json(
      { error: { code: 'WRONG_PASSWORD', message: 'The password is incorrect' } },
      { status: 400 },
    );
    open('/settings');
    await userEvent.click(await screen.findByText('Change email'));
    await type('New email', 'new@demo.test');
    await type('Your password', 'wrong');
    await press('Send a code to the new email');
    expect((await screen.findByRole('alert')).textContent).toBe('The password is incorrect');
    expect(screen.queryByLabelText('6-digit code')).toBeNull();
  });
});

describe('deleting the account', () => {
  it('says what stays, asks for password and code, then returns to the login page', async () => {
    routes['POST /me/account/deletion'] = { message: 'ok' };
    routes['POST /me/account/deletion/confirm'] = null;
    open('/settings');
    await userEvent.click(await screen.findByRole('link', { name: 'Delete my account' }));
    expect(await screen.findByText(/your name stays on the receipts/)).toBeTruthy();

    await type('Your password', 'my password');
    await press('Email me a code');
    expect(bodyOf('POST /me/account/deletion/confirm')).toBeUndefined();
    await type('6-digit code', '123456');
    await press('Delete my account for good');

    expect(await screen.findByText('Your account is deleted. Goodbye!')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Log in' })).toBeTruthy();
    expect(bodyOf('POST /me/account/deletion/confirm')).toEqual({ code: '123456' });
  });

  it('explains why it is not possible yet', async () => {
    const message = 'You still live at Palm Court, 101. Move out first.';
    routes['GET /me/account/deletion'] = { blockers: [{ reason: 'lives_there', message }] };
    open('/settings/delete-account');
    expect(await screen.findByText(message)).toBeTruthy();
    expect(screen.queryByLabelText('Your password')).toBeNull();
  });

  it('is also there for someone without a home or a team', async () => {
    routes['GET /me'] = { user, memberships: [] };
    open('/');
    await userEvent.click(await screen.findByRole('link', { name: 'Profile and settings' }));
    await userEvent.click(await screen.findByRole('link', { name: 'Delete my account' }));
    expect(await screen.findByLabelText('Your password')).toBeTruthy();
  });
});
