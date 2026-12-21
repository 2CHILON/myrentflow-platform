# Billing API

Monthly bills and what each tenant owes. All endpoints need `Authorization: Bearer <accessToken>`, act under a membership (`X-Membership-Id`, see [auth](auth.md#choosing-a-membership-x-membership-id)) and require `charge:read`. Paying them is described in [payments](payments.md).

| Endpoint | Result |
| --- | --- |
| `GET /me/bills` | the tenant's own bills; former tenants keep access |
| `GET /tenancies/:id/bills` | the bills of one tenancy, for staff of that property (or the tenant themselves) |
| `GET /balances?propertyId=` | who owes money, largest amount first; caretakers and landlords see their properties |

Anything out of reach answers **404**.

### `GET /me/bills`, `GET /tenancies/:id/bills`

```json
{
  "owed": 18500,
  "overdue": 0,
  "credit": 0,
  "awaitingConfirmation": 0,
  "charges": [
    { "id": "...", "type": "rent", "period": "2027-01", "amount": 10000, "amountPaid": 0, "status": "unpaid", "dueDate": "2027-01-05T00:00:00.000Z", "overdue": false, "meter": null }
  ]
}
```

`credit` is money paid ahead; the next bills use it automatically. `awaitingConfirmation` is what the tenant [reported as paid](payments.md#paying-without-a-prompt) and staff have not confirmed; it is still part of `owed`. `type` is `deposit`, `rent`, `service`, `water`, `electricity`, `garbage` or `fees`. `status` is `unpaid`, `partly_paid` or `paid`. A bill is `overdue` once its whole due day has passed with money still owed. Newest month first. For water and electricity, `meter` shows how the amount was worked out: `{ "previous": 100, "current": 112.5, "usage": 12.5, "rate": 150 }`. For one-off fees, `items` lists them: `[{ "label": "Key fee", "amount": 1000 }]`.

### `GET /balances`

```json
{
  "owed": 27000,
  "overdue": 8500,
  "balances": [
    { "tenancyId": "...", "propertyId": "...", "doorNumber": "101", "tenantName": "Amina Otieno", "owed": 18500, "overdue": 0 }
  ]
}
```

Tenancies that owe nothing are left out.

## How bills are made

| Situation | Bills |
| --- | --- |
| Tenant accepts an invitation | the **first payment**: deposit, a **full** month's rent, service charge and garbage fee, and any one-off fees, all due on the move-in day |
| Each new month | rent, service charge and garbage fee, due on the tenant's own day |
| The month of the [move-out](move-outs.md) | the last one, billed in full |
| Tenant already lived there (start date before the month they accept) | a full current month; no older rent and no deposit, because those were settled before MyRentFlow |
| A water or electricity meter is read | the units used, due on the tenant's next due day, see [meters](meters.md#how-a-reading-becomes-a-bill) |
| Amount is 0 | no bill |
| Tenancy has ended | no new bills |

Rent, deposit and service charge are copied from the tenancy's agreed terms when the bill is made, utility prices from the property. Changing a price affects the next bill and never rewrites an old one. Months and days are in UTC.

### The tenant's own due day

Each tenant pays on their own day of the month, `terms.rentDueDay`. It is set on the [invitation](invitations.md#post-invitationstenants) and starts as the move-in day: moving in on 20 January, the first payment is due on 20 January and rent on 20 February, 20 March and so on. Every bill covers a whole month, so nobody pays for days they did not live there. A move-in on the 29th, 30th or 31st makes the 28th the due day, because every month has a 28th. The landlord may choose another day, for example the 5th for everyone, and can change it later with [`PATCH /tenancies/:id/terms`](invitations.md#advertised-rent-and-agreed-rent).

Tenancies made before tenants had their own day have no `rentDueDay` and follow the property's (1 to 28, default 5, set with `POST /properties` or `PATCH /properties/:id`).

### The first payment

What a tenant pays to move in is shown twice, so nobody is surprised:

- **before accepting**, as `firstPayment` on each invitation in `GET /me/invitations`;
- **after accepting**, as `firstPayment` in `GET /me/home`, until it is paid.

```json
{
  "dueDate": "2027-01-20T00:00:00.000Z",
  "lines": [
    { "type": "deposit", "amount": 20000, "amountPaid": 0, "items": null },
    { "type": "rent", "amount": 20000, "amountPaid": 0, "items": null },
    { "type": "service", "amount": 500, "amountPaid": 0, "items": null },
    { "type": "fees", "amount": 1000, "amountPaid": 0, "items": [{ "label": "Key fee", "amount": 1000 }] }
  ],
  "total": 41500,
  "owed": 41500
}
```

`amountPaid` and `owed` are only in `GET /me/home`. It is `null` once everything is paid, and for a tenant who already lived there, who has no first payment.

## The billing schedule

The API looks for missing bills every 6 hours, and a server also when it starts ([on Lambda](../deployment/lambda.md), the AWS scheduler asks for it). If it was off on the 1st, it catches up at the next check. Running twice is harmless: a unique index allows one bill per tenancy, type and month.
