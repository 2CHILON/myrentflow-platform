# Auth API: accounts

Endpoints for creating an account, confirming the email address and resetting a password. Login, MFA and sessions are documented in the next part.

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

## Endpoints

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

Changing the password records `passwordChangedAt`; sessions created before that moment will be rejected once login is in place.

## One-time codes

| Property | Value |
| --- | --- |
| Format | 6 digits, cryptographically random |
| Lifetime | 10 minutes |
| Attempts | 5 wrong tries, then the code is destroyed |
| Storage | SHA-256 hash only, bound to the user and purpose |
| Reuse | single use; issuing a new code cancels the previous one |

## Rate limits

Per IP address, in a 15-minute window. Exceeding a limit returns **429 `TOO_MANY_REQUESTS`** with `RateLimit` headers saying when to retry.

| Endpoints | Limit |
| --- | --- |
| signup, resend-code, password/forgot | 10 |
| verify-email, password/reset | 20 |

## Email in development

Until Amazon SES is connected, emails are printed in the API console (`npm run dev:api`), so you can copy codes from there.
