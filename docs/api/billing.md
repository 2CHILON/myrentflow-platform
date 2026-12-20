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

`credit` is money paid ahead; the next bills use it automatically. `awaitingConfirmation` is what the tenant [reported as paid](payments.md#paying-without-a-prompt) and staff have not confirmed; it is still part of `owed`. `type` is `deposit`, `rent`, `service`, `water`, `electricity` or `garbage`. `status` is `unpaid`, `partly_paid` or `paid`. A bill is `overdue` once its whole due day has passed with money still owed. Newest month first. For water and electricity, `meter` shows how the amount was worked out: `{ "previous": 100, "current": 112.5, "usage": 12.5, "rate": 150 }`.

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
| Tenant accepts an invitation | deposit, plus rent, service charge and garbage fee for the **days left** in the first month (moving in on 20 January pays 12/31), due on the move-in day |
| Each new month | full rent, service charge and garbage fee, due on the property's `rentDueDay` |
| The month of the [move-out](move-outs.md) | the last one, billed in full |
| Tenant already lived there (start date before the month they accept) | a full current month; no older rent and no deposit, because those were settled before MyRentFlow |
| A water or electricity meter is read | the units used, see [meters](meters.md#how-a-reading-becomes-a-bill) |
| Amount is 0 | no bill |
| Tenancy has ended | no new bills |

Rent, deposit and service charge are copied from the tenancy's agreed terms when the bill is made, utility prices from the property. Changing a price affects the next bill and never rewrites an old one. Months and days are in UTC.

`rentDueDay` (1 to 28, default 5) is set with `POST /properties` or `PATCH /properties/:id`. It stops at 28 so that every month has that day.

## The billing schedule

The API looks for missing bills every 6 hours, and a server also when it starts ([on Lambda](../deployment/lambda.md), the AWS scheduler asks for it). If it was off on the 1st, it catches up at the next check. Running twice is harmless: a unique index allows one bill per tenancy, type and month.
