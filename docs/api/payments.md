# Payments API

Tenants pay their bills with M-Pesa, straight into the landlord's own [Till or Paybill](payment-accounts.md). All endpoints except the callback need `Authorization: Bearer <accessToken>` and act under a membership (`X-Membership-Id`, see [auth](auth.md#choosing-a-membership-x-membership-id)).

Outside production only Safaricom's **sandbox** (test money) is used. A property without an account then uses the shared sandbox account from the settings; in production its tenants cannot pay until one is connected.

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
| `GET /payments/options` | `payment:create` | how this tenant pays: prompt, or number only |
| `POST /payments/reports` | `payment:create` | "I've paid": reports a payment made without a prompt |
| `POST /payments/:id/confirm` | `payment:confirm` (staff) | the money arrived; makes the receipt |
| `POST /payments/:id/reject` | `payment:confirm` | the money was not found |
| `POST /payments/records` | `payment:confirm` | records a payment the tenant did not report |
| `POST /payments/:id/reverse` | `payment:confirm` | cancels a payment confirmed by mistake |
| `GET /payments/:id` | `payment:read` | one payment with its receipt; the app polls this while waiting |
| `GET /payments?propertyId=` | `payment:read` | the latest 200: a tenant's own, or those of the properties a staff member can reach |

### `POST /payments`

```json
{ "phone": "0712345678", "amount": 5000 }
```

Both are optional: `phone` defaults to the one on the tenant's profile, `amount` to everything owed. A tenant can pay part of the bill, or more than is owed, up to KES 250,000 at once.

**202** `{ "payment": { "id": "...", "status": "pending", ... } }`. This means the prompt was sent, **not** that the rent is paid.
**409** a prompt is already waiting for the PIN, the landlord connected only a number, or M-Pesa is not set up. **502 `MPESA_UNAVAILABLE`** Safaricom refused or did not answer.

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
    "reportedCode": null,
    "handledBy": null,
    "reversal": null,
    "receipt": {
      "number": "MRF-000001",
      "mpesaReceipt": "TLJ7ABC123",
      "paidAt": "...",
      "recordedAt": "...",
      "recordedBy": "M-Pesa, automatic",
      "reversed": false,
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
| `reported` | the tenant says they paid; staff must confirm or reject it |
| `rejected` | staff did not find the money; see `failureReason` |
| `reversed` | confirmed by mistake and cancelled; the receipt stays visible |
| `reversal` | the entry that cancelled it, with its own number in `reversal` |

`recordedBy` on a receipt is `M-Pesa, automatic`, or the name of the staff member who confirmed the payment.

## Paying without a prompt

`GET /payments/options` tells the app which Pay screen to show:

```json
{ "mode": "manual", "kind": "paybill", "number": "400400", "accountNumber": "101" }
```

`mode` is `prompt` (use `POST /payments`), `manual` (pay the number in M-Pesa, then report it) or `none`. `accountNumber` is the door number for a Paybill, and `null` for a Till.

### `POST /payments/reports`

```json
{ "mpesaCode": "TLJ7ABC123", "amount": 10000, "paidOn": "2027-01-05" }
```

`paidOn` defaults to today. **201** with status `reported`. The bill stays open, and `GET /me/bills` shows the amount as `awaitingConfirmation`. The time of the report is kept, so a tenant can prove when they said so.

The landlord and caretaker of the property are emailed at once, then every day until one of them confirms or rejects it. After 3 days the property managers are emailed too (at once if the property has no landlord or caretaker). A report never confirms itself, because anyone can type a code.

### Staff

| Request | Body |
| --- | --- |
| `POST /payments/:id/confirm` | none |
| `POST /payments/:id/reject` | `{ "reason": "Not on our statement" }` |
| `POST /payments/records` | `{ "tenancyId": "...", "mpesaCode": "...", "amount": 10000, "paidOn": "2027-01-05" }` |
| `POST /payments/:id/reverse` | `{ "reason": "Wrong tenant" }` |

- Check the code **and the amount** on the M-Pesa statement before confirming. If the amount is wrong, reject the report.
- An M-Pesa code can settle only one payment.
- Nobody can handle their own rent, for example a caretaker who also rents in the building (**403**).
- Payments are never edited or deleted. A reversal is a second entry with its own number, reason and name; the bills it had paid are open again, and the tenant is told by email.
- A payment Safaricom confirmed cannot be reversed here (**409**), because the money really moved.

## How money is used

1. The oldest due bill is paid first, in full or in part.
2. Anything left over is kept as credit, shown as `credit` in [`GET /me/bills`](billing.md).
3. New bills use the credit as soon as they are made.

## Confirmation and safety

Only Safaricom's confirmation or a staff member marks a payment as paid, never the tenant.

| Risk | Protection |
| --- | --- |
| Someone posts a fake confirmation | each payment's callback address holds a 256-bit random secret (stored as a hash, kept out of the logs), and the prompt id and amount must match |
| Safaricom sends the same confirmation twice | confirming is idempotent, and an M-Pesa code can settle only one payment |
| The confirmation never arrives | every minute the API asks Safaricom about open payments; `mpesaReceipt` stays `null` unless the confirmation arrives later, because that answer does not include the code |
| The account changes while a payment is open | the account cannot change during a prompt, and later checks go only to the account that sent it |
| The tenant taps Pay twice | a unique index allows one pending prompt per tenancy |
| A payment and a new bill arrive together | both update the tenancy first, so MongoDB handles them one after the other |

A confirmation that does not match its payment changes nothing and is logged as an error, to be checked by hand.

## Trying the sandbox

See [local setup](../guides/local-setup.md#m-pesa-sandbox).
