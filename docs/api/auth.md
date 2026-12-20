# Auth API

Endpoints for accounts (signup, email confirmation, password reset) and sessions (login with MFA, refresh, logout). The design behind sessions is in [ADR-0005](../architecture/adr/0005-session-tokens.md).

All requests and responses are JSON. Errors use one shape:

```json
{ "error": { "code": "INVALID_CODE", "message": "The code is invalid or has expired" } }
```

Validation errors (`400 BAD_REQUEST`) add a `details` array listing each invalid field.

## Protection against account enumeration

Endpoints that receive only an email address answer **`202 Accepted`** with the same message whether or not the email is registered:

```json
{ "message": "If the details are valid, we have sent you an email." }
```

The real outcome is communicated by email, to the inbox owner only.

## Account endpoints

### `POST /auth/signup`

Creates an account and emails a 6-digit confirmation code.

| Field | Rules |
| --- | --- |
| `email` | valid email; trimmed and lowercased |
| `password` | 10 to 128 characters |
| `name` | 1 to 120 characters |
| `phone` | optional, up to 20 characters |

**202** always (see above). If the email already has a confirmed account, its owner receives a warning email instead of a code. If it has an unconfirmed account, the details are replaced, because only the inbox owner can confirm it.

### `POST /auth/verify-email`

```json
{ "email": "amina@example.com", "code": "123456" }
```

**200** `{ "message": "Email confirmed. You can now log in." }`
**400 `INVALID_CODE`**: wrong, expired or already used code, or unknown email.

### `POST /auth/resend-code`

```json
{ "email": "amina@example.com" }
```

**202** always. Sends a new confirmation code if the account exists and is unconfirmed; the previous code stops working.

### `POST /auth/password/forgot`

```json
{ "email": "amina@example.com" }
```

**202** always. Sends a reset code if a confirmed, active account exists.

### `POST /auth/password/reset`

```json
{ "email": "amina@example.com", "code": "123456", "newPassword": "a long new passphrase" }
```

**200** `{ "message": "Password changed. Please log in again." }` and a "password changed" email is sent.
**400 `INVALID_CODE`** otherwise.

Changing the password signs the user out everywhere: all refresh tokens are revoked, and access tokens issued before the change are refused.

## Session endpoints

Login is two steps: password, then a 6-digit code emailed to the user (MFA).

```mermaid
sequenceDiagram
  participant C as Client
  participant API
  C->>API: POST /auth/login (email, password)
  API-->>C: { mfaRequired: true, mfaTicket } + code by email
  C->>API: POST /auth/mfa/verify (mfaTicket, code)
  API-->>C: { accessToken } + refresh cookie
  C->>API: GET /me (Authorization: Bearer accessToken)
  Note over C,API: 15 minutes later the access token expires
  C->>API: POST /auth/refresh (cookie sent automatically)
  API-->>C: new accessToken + new refresh cookie
```

### `POST /auth/login`

```json
{ "email": "amina@example.com", "password": "correct horse battery" }
```

**200** `{ "mfaRequired": true, "mfaTicket": "<jwt>" }` and a login code is emailed. The ticket is valid for 10 minutes and cannot be used as an access token.
**401 `INVALID_CREDENTIALS`**: wrong password *or* unknown email (same answer and same response time for both).
**403 `EMAIL_NOT_VERIFIED`**: correct password, but the email is not confirmed yet.

Users with MFA turned off receive the session response below directly.

### `POST /auth/mfa/verify`

```json
{ "mfaTicket": "<jwt>", "code": "123456" }
```

**200** session response:

```json
{ "accessToken": "<jwt>", "tokenType": "Bearer", "expiresIn": 900 }
```

plus a `Set-Cookie: mrf_refresh=...; HttpOnly; SameSite=Strict; Path=/auth` header (`Secure` in production).
**400 `INVALID_CODE`**, **401** for an invalid or expired ticket.

### `POST /auth/refresh`

No body: the browser sends the `mrf_refresh` cookie automatically. Returns a new session response and a **new** cookie; the old refresh token stops working.
**401 `SESSION_EXPIRED`**: missing, expired, revoked or reused token. Reusing an already-used token revokes the whole session (see ADR-0005).

### `POST /auth/logout`

Ends the current session and clears the cookie. **204**, even if there was no session.

### `GET /me`

Requires `Authorization: Bearer <accessToken>`.

**200**

```json
{
  "user": { "id": "...", "email": "amina@example.com", "name": "Amina Otieno", "phone": null, "emailVerified": true },
  "memberships": [
    { "id": "...", "role": "tenant", "organization": { "id": "...", "name": "Acme Homes" } }
  ]
}
```

An empty `memberships` list means the user has no home or workspace yet ("No home yet").
**401** `UNAUTHORIZED` (missing or invalid token), `TOKEN_EXPIRED` (refresh and retry), or `SESSION_EXPIRED` (log in again).

### `PATCH /me`

```json
{ "name": "Amina Otieno", "phone": "0712345678" }
```

Changes the signed-in person's own profile. A field left out stays as it is, and an empty `phone` removes the number. **200** `{ "user": { ... } }`. **400** for anything else, such as `email`: it is the login, so a new one must be confirmed first. That, and deleting an account, is in [own account](account.md).

Receipts and records keep the name of the staff member as it was when they were made.

## Choosing a membership: `X-Membership-Id`

Routes that touch organization data act under one membership. Send its id from `GET /me` in the `X-Membership-Id` header. It can be left out when the user has exactly one active membership.

| Response | Meaning |
| --- | --- |
| **400 `MEMBERSHIP_REQUIRED`** | several memberships and no header |
| **403 `NO_MEMBERSHIP`** | the user has no active membership |
| **403 `FORBIDDEN`** | unknown membership, or the role lacks the permission |

## One-time codes

| Property | Value |
| --- | --- |
| Format | 6 digits, cryptographically random |
| Lifetime | 10 minutes |
| Attempts | 5 wrong tries, then the code is destroyed |
| Storage | SHA-256 hash only, bound to the user and purpose |
| Reuse | single use; issuing a new code cancels the previous one |
| New email | the code also only works for the address it was sent to |

## Rate limits

Per IP address, in a 15-minute window. Exceeding a limit returns **429 `TOO_MANY_REQUESTS`** with `RateLimit` headers saying when to retry.

| Endpoints | Limit |
| --- | --- |
| signup, login, resend-code, password/forgot, starting an [email change or deletion](account.md) | 10 |
| verify-email, mfa/verify, password/reset, confirming an email change or deletion | 20 |

## Sending emails

Emails are sent through a Gmail account, or printed in the API console when none is connected ([how to connect one](../guides/local-setup.md#real-emails-through-gmail)).

When Gmail does not accept an email that the answer depends on, such as a login code, the answer is **503** `EMAIL_NOT_SENT`. Two endpoints never say so, because it would reveal that the address has an account: `resend-code` and `password/forgot`. They always answer the same, after at least 3 seconds.
