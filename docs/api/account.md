# Own account API

Changing your email and deleting your account. Both need `Authorization: Bearer <accessToken>` and are always about the signed-in person: nobody can do this for someone else, whatever their role. No membership is needed.

| Endpoint | Body | Result |
| --- | --- | --- |
| `POST /me/account/email` | `email` (the new one), `password` | **202**; a code goes to the new address |
| `POST /me/account/email/confirm` | `email`, `code` | **200** with a new session, like [login](auth.md#post-authmfaverify) |
| `GET /me/account/deletion` | | why the account cannot be deleted yet: `{ "blockers": [{ "reason", "message" }] }` |
| `POST /me/account/deletion` | `password` | **202**; a code goes to the account's email |
| `POST /me/account/deletion/confirm` | `code` | **204**; the account is gone |

**400 `WRONG_PASSWORD`**, **400 `INVALID_CODE`**: codes work as described in [auth](auth.md#one-time-codes).

## Changing the email

- Until the code is entered, nothing changes and the old email keeps working.
- The password is asked again, so an unlocked phone is not enough to take over an account.
- Every other device is signed out, and waiting codes, such as a password reset in the old inbox, stop working.
- The old address gets a message that the email was changed.
- If the new address already has an account, the answer is the same **202**, and only its owner is told. Otherwise anyone could find out who uses MyRentFlow. A signup that was never confirmed does not count as an account.
- Invitations belong to the address they were sent to. Answer them before changing the email, or ask for a new one.

## Deleting the account

It happens at once and cannot be undone. It is refused with **409 `ACCOUNT_IN_USE`** for:

| `reason` | Who |
| --- | --- |
| `lives_there` | a tenant whose tenancy has not ended |
| `deposit` | a tenant who left, but whose deposit is not settled |
| `only_manager` | the only property manager of an organization |

| Removed | Kept |
| --- | --- |
| name, email, phone, password and all sessions | bills, payments, receipts and repairs, with "Deleted user" as the tenant |
| calendar notes and notifications | what they wrote in repairs and comments |
| phone and bank details for the refund, the phone number on payments, the reason for moving out | the name of caretakers, landlords and managers on what they did as staff, because a receipt must say who recorded it |
| their name and email in notifications of others | emails that were already sent |

This is called **anonymizing**: deleting the records themselves would break the landlord's totals. An empty user record stays for them to point to.

Everything happens in one database transaction: if one step fails, nothing is deleted. The reasons above are checked again inside it, so two managers who leave at the same moment cannot leave an organization without one.

The freed email can sign up again, as a new person without the old records.
