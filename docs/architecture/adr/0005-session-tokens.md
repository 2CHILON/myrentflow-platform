# ADR-0005: Short-lived access tokens with rotating refresh tokens

- **Status:** Accepted
- **Date:** 2026-12-18

## Context

After login, every API request must prove who is calling. The web app (and later the Android app) needs sessions that last weeks without asking for the password and MFA code each time, while a stolen token must be as harmless as possible. MFA by emailed code is required at login (TEN-03).

## Options considered

1. **Server-side sessions** (random session id in a cookie, looked up on every request): simple to revoke, but every request hits the database and the Android client would need cookie handling.
2. **One long-lived JWT**: no database lookups, but a stolen token works until it expires and cannot be revoked.
3. **Short-lived access JWT + long-lived refresh token with rotation**: the access token is used on every request; the refresh token is only used to get new access tokens and is replaced each time.

## Decision

Option 3.

| Token | Lifetime | Where it lives | Stored on the server |
| --- | --- | --- | --- |
| Access token (JWT, HS256) | 15 minutes | app memory, sent as `Authorization: Bearer` | no |
| Refresh token (256-bit random) | 30 days | `httpOnly`, `SameSite=Strict`, `Path=/auth` cookie; `Secure` in production | SHA-256 hash only |
| MFA ticket (JWT) | 10 minutes | app memory between the two login steps | no |

- **Rotation:** each refresh token works once and is replaced by a new one in the same *family* (one family per login).
- **Reuse detection:** if a used refresh token is presented again, someone has a copy. The whole family is revoked, so both the attacker and the user must log in again. Other logins (other devices) are not affected.
- **Instant revocation where it matters:** the `authenticate` middleware loads the user on every request, so closed accounts and tokens issued before a password change are refused immediately, not after 15 minutes.
- **Separate audiences** (`myrentflow:access`, `myrentflow:mfa`) stop one kind of token being used as another; only HS256 is accepted.

## Consequences

- The web app keeps the access token in memory (not `localStorage`, where injected scripts could read it) and calls `/auth/refresh` on page load and when it gets `TOKEN_EXPIRED`.
- `SameSite=Strict` requires the web app and API to be on the same site (for example `app.myrentflow.com` and `api.myrentflow.com`); this is settled in the `aws-infra` branch.
- Signing out everywhere (`revokeAllSessions`) is a single database update; it is used on password reset and will be used on account closure and moving out.
- The Android app will send the refresh token in a header instead of a cookie; the server side stays the same.
