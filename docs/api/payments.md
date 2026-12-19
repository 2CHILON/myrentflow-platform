# Payments API

Tenants pay their bills with M-Pesa. All endpoints except the callback need `Authorization: Bearer <accessToken>` and act under a membership (`X-Membership-Id`, see [auth](auth.md#choosing-a-membership-x-membership-id)).

**Current limit:** every organization uses Safaricom's **sandbox** (test money), and M-Pesa is switched off in production. Connecting each landlord's own Till or Paybill comes in a later PR.

```mermaid
sequenceDiagram
  participant T as Tenant
  participant API
  participant S as Safaricom (Daraja)
  T->>API: POST /payments
  API->>S: STK Push request
  API-->>T: 202, status pending
  S->>T: PIN prompt on the phone
  T->>S: enters PIN
  S->>API: POST /callbacks/mpesa/:id/:secret
  Note over API: one transaction: payment confirmed,<br/>receipt numbered, oldest bills paid
  API-->>T: receipt by email
  T->>API: GET /payments/:id
```

| Endpoint | Permission | Result |
| --- | --- | --- |
| `POST /payments` | `payment:create` (tenants) | sends the PIN prompt |
| `GET /payments/:id` | `payment:read` | one payment with its receipt; the app polls this while waiting |
| `GET /payments?propertyId=` | `payment:read` | the latest 200: a tenant's own, or those of the properties a staff member can reach |

### `POST /payments`

```json
{ "phone": "0712345678", "amount": 5000 }
```

Both are optional: `phone` defaults to the one on the tenant's profile, `amount` to everything owed. A tenant can pay part of the bill, or more than is owed, up to KES 250,000 at once.

**202** `{ "payment": { "id": "...", "status": "pending", ... } }`. This means the prompt was sent, **not** that the rent is paid.
**409** a prompt is already waiting for the PIN, or M-Pesa is not set up. **502 `MPESA_UNAVAILABLE`** Safaricom refused or did not answer.

Limited to 30 requests per 15 minutes per IP address.

### `GET /payments/:id`

```json
{
  "payment": {
    "id": "...",
    "tenancyId": "...",
    "method": "mpesa",
    "amount": 20000,
    "phone": "254712345678",
    "status": "confirmed",
    "failureReason": null,
    "createdAt": "...",
    "receipt": {
      "number": "MRF-000001",
      "mpesaReceipt": "TLJ7ABC123",
      "paidAt": "...",
      "paidFor": [{ "type": "rent", "period": "2027-01", "amount": 10000 }],
      "credit": 1500
    }
  }
}
```

| Status | Meaning |
| --- | --- |
| `pending` | the prompt is on the phone |
| `unconfirmed` | no answer after 5 minutes; the API keeps asking Safaricom for 24 hours, and the tenant may try again |
| `confirmed` | Safaricom says the money moved; `receipt` is filled in |
| `failed` | cancelled, wrong PIN, not enough money; see `failureReason` |

## How money is used

1. The oldest due bill is paid first, in full or in part.
2. Anything left over is kept as credit, shown as `credit` in [`GET /me/bills`](billing.md).
3. New bills use the credit as soon as they are made.

## Confirmation and safety

Only the server marks a payment as paid, never the client.

| Risk | Protection |
| --- | --- |
| Someone posts a fake confirmation | each payment's callback address holds a 256-bit random secret (stored as a hash, kept out of the logs), and the prompt id and amount must match |
| Safaricom sends the same confirmation twice | confirming is idempotent, and an M-Pesa code can settle only one payment |
| The confirmation never arrives | every minute the API asks Safaricom about open payments; `mpesaReceipt` stays `null` unless the confirmation arrives later, because that answer does not include the code |
| The tenant taps Pay twice | a unique index allows one pending prompt per tenancy |
| A payment and a new bill arrive together | both update the tenancy first, so MongoDB handles them one after the other |

A confirmation that does not match its payment changes nothing and is logged as an error, to be checked by hand.

## Trying the sandbox

See [local setup](../guides/local-setup.md#m-pesa-sandbox).
