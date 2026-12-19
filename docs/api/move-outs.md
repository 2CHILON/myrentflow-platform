# Moving out API

From giving notice to the deposit refund. All endpoints need `Authorization: Bearer <accessToken>` and act under a membership (`X-Membership-Id`, see [auth](auth.md#choosing-a-membership-x-membership-id)). Anything out of reach answers **404**.

```mermaid
stateDiagram-v2
  [*] --> requested: short notice
  [*] --> scheduled: enough notice
  requested --> scheduled: landlord accepts
  requested --> cancelled
  scheduled --> cancelled: landlord cancels
  scheduled --> settling: last day is over
  settling --> completed: refund recorded
```

| Endpoint | Permission | Who |
| --- | --- | --- |
| `POST /move-outs` | `moveout:request` | the tenant gives notice |
| `POST /move-outs/:id/withdraw` | `moveout:request` | the tenant, while it is `requested` |
| `PUT /move-outs/:id/refund-to` | `moveout:refund_details` | the tenant, until the refund is paid, also after leaving |
| `GET /move-outs?propertyId=&status=` | `moveout:read` | the latest 200: a tenant's own, or those of the properties staff can reach |
| `GET /move-outs/:id` | `moveout:read` | one move-out |
| `POST /move-outs/by-staff` | `account:close` | landlords and property managers end a tenancy |
| `POST /move-outs/:id/approve` | `moveout:approve` | accept short notice |
| `POST /move-outs/:id/cancel` | `moveout:approve` | before the last day, with a `reason` |
| `PUT /move-outs/:id/deductions` | `moveout:approve` | while `settling` |
| `POST /move-outs/:id/complete` | `moveout:approve` | record the refund |

Caretakers see dates and statuses, but no amounts and no bank details.

## Giving notice

```json
{
  "moveOutDate": "2027-01-31",
  "reason": "New job",
  "refundTo": { "method": "bank", "bankName": "Equity", "accountName": "Tom Tenant", "accountNumber": "0123456789" }
}
```

`moveOutDate` is the last day the tenant lives there, at most a year ahead. `reason` is optional. Without `refundTo` the refund goes by M-Pesa to the phone number on the tenant's profile; `{ "method": "mpesa", "phone": "0712345678" }` gives another number.

Notice of at least the property's `noticeDays` (30 by default) is `scheduled` straight away. Less is `requested`, and a landlord or property manager accepts or cancels it. From `scheduled` on, the unit shows as "soon empty" in the [stats](stats.md).

`POST /move-outs/by-staff` takes `tenancyId`, `moveOutDate` and a required `reason`, is always `scheduled`, and emails the tenant.

## The last day

When the last day is over (UTC, checked every hour):

- the tenancy is `vacated` and the unit is vacant again
- the membership becomes `former_tenant`: all records stay readable, house images do not
- the deposit the tenant really paid is fixed as `depositHeld`; what was never paid of it is no longer asked for
- tenant and landlord get an email

The month of the move-out is the last one billed, in full. **Read the meters on or before the last day**: a later reading is not billed to the tenant who left.

## Settling the deposit

```json
{ "deductions": [{ "reason": "Wall switches", "amount": 5000 }] }
```

`PUT` replaces the whole list. The tenant gets the new breakdown by email each time, and sees it in the app:

```json
"settlement": {
  "lines": [
    { "label": "Deposit", "amount": 10000 },
    { "label": "Wall switches", "amount": -5000 }
  ],
  "refund": 5000,
  "stillOwed": 0,
  "depositAssumed": false,
  "deductions": [{ "reason": "Wall switches", "amount": 5000 }]
}
```

`deductions` is the list as it was sent, so a form can start from it.

Refund = deposit + money paid ahead - unpaid bills - deductions. If that is below zero, the refund is 0 and `stillOwed` says what the tenant owes.

`depositAssumed` is `true` when the deposit was paid before the tenant joined MyRentFlow, so only the agreed amount is known. Only then may the landlord also send `depositHeld` with what was really paid.

## Recording the refund

The landlord sends the money from their own M-Pesa or bank, then records it:

```json
{ "amount": 5000, "method": "mpesa", "transactionCode": "TLJ7REFUND", "paidOn": "2027-02-02" }
```

`paidOn` defaults to today. A refund of 0 needs only `{ "amount": 0 }`. **400** if the method or code is missing. **409** if:

- `amount` is not exactly the `refund` in the breakdown, for example because a payment arrived in the meantime
- a payment of this tenant is still waiting to be confirmed or rejected
- the code was already used for another refund

Nobody can settle their own deposit (**403**). MyRentFlow records the code but cannot check with Safaricom or the bank that the money was sent; the name of whoever recorded it, and when, is kept.

Completing it happens in one transaction: open bills covered by the deposit are marked paid with a receipt (payment method `deposit`), the breakdown is frozen, and the tenancy is `closed`. The tenant then gets a last message with the breakdown and transaction code, the other landlords and managers are told, and the tenant is signed out everywhere (within 15 minutes on devices that are still open). Their account stays, so they can log in again to read their records or join their next home.
