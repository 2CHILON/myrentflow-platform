# ADR-0006: Encrypt landlords' payment keys with a key outside the database

- **Status:** Accepted
- **Date:** 2026-12-19

## Context

Rent goes straight into each landlord's own Till or Paybill. To send the PIN prompt for that account, the API needs the landlord's Daraja keys (consumer key, consumer secret, passkey). It must be able to read them again, so hashing, as used for passwords, is not possible. A leaked database must not reveal them.

## Options considered

1. **Plain text in the database**: simplest, but any database leak, backup or curious colleague reveals every landlord's keys.
2. **Encrypt in the API, with the encryption key in the server's settings**: a stolen database is useless on its own. No cost and no extra service.
3. **AWS KMS or Secrets Manager**: the encryption key never leaves AWS and every use is logged, but it costs money per key or secret and ties local development to AWS.

## Decision

Option 2, with AES-256-GCM from Node's own `crypto` module ([`secret-box.ts`](../../../apps/api/src/lib/secret-box.ts)). The key is `PAYMENT_KEYS_SECRET`, 32 random bytes.

- A new random nonce is used every time, so equal keys never look equal.
- GCM detects changes: an edited box does not open.
- Each box is tied to its organization and connection, so copying it to another account does not work.
- Landlords who do not want to share keys can connect the number only.

## Consequences

- Someone who takes over the **server** can still open the boxes; this protects against database leaks, not against that.
- Losing `PAYMENT_KEYS_SECRET` means every landlord must enter their keys again. Keep a safe copy outside the database.
- Boxes start with a version (`v1`), so moving to AWS KMS or changing the key later is possible. Changing the key needs a script that re-encrypts all boxes; it is not written yet.
- These keys are used to ask tenants to pay into the account. Refunds will need different Safaricom credentials, and storing those needs its own decision.
