# Meters API

Water and electricity are billed from meter readings; garbage is a fixed amount per month. All endpoints need `Authorization: Bearer <accessToken>` and act under a membership (`X-Membership-Id`, see [auth](auth.md#choosing-a-membership-x-membership-id)). Anything out of reach answers **404**.

| Endpoint | Permission | Result |
| --- | --- | --- |
| `GET /me/meters` | `charge:read` (tenants and former tenants) | the tenant's own readings, usage and bills |
| `GET /meters?propertyId=` | `meter:read` (caretakers, landlords, property managers) | the prices, and the latest reading of every unit |
| `GET /meters/:unitId/readings` | `meter:read` | the latest 200 readings of one unit, voided ones included |
| `POST /meters/:unitId/readings` | `meter:record` (caretakers, landlords, property managers) | saves a reading and makes the bill |
| `POST /meters/readings/:readingId/void` | `meter:record` | takes back a wrong reading and its bill |

Staff only reach the properties they look after.

### `GET /me/meters`

```json
{
  "water": {
    "price": 150,
    "readings": [
      { "id": "...", "value": 112.5, "readAt": "2027-01-31T00:00:00.000Z", "usage": 12.5, "bill": { "type": "water", "amount": 1875, "status": "unpaid", "...": "..." } },
      { "id": "...", "value": 100, "readAt": "2026-12-31T00:00:00.000Z", "usage": null, "bill": null }
    ]
  },
  "electricity": { "price": 25.5, "readings": [] }
}
```

Newest first; `bill` has the same shape as in [`GET /me/bills`](billing.md). Readings belong to the unit, not to the tenant, so only those from the tenant's start date to their move-out date are returned. The first of them has no `usage`, because it counts from a reading before their time. Voided readings are left out. `price` is the price today, and `null` for former tenants.

## Prices

Set per property with `POST /properties` or `PATCH /properties/:id`, one at a time or together:

```json
{ "utilities": { "waterRate": 150, "electricityRate": 25.5, "garbageFee": 300 } }
```

Rates are per unit on the meter, with at most 2 decimals. `garbageFee` is a whole amount per month. All three default to 0, which means "not billed through MyRentFlow". A new price applies to the next bills and never rewrites an old one.

### `POST /meters/:unitId/readings`

```json
{ "type": "water", "value": 112.5, "readAt": "2027-01-31", "meterReplaced": false }
```

`type` is `water` or `electricity`. `readAt` defaults to today. Set `meterReplaced` when a new meter starts again from a low number.

**201**

```json
{
  "reading": {
    "id": "...",
    "unitId": "...",
    "type": "water",
    "value": 112.5,
    "readAt": "2027-01-31T00:00:00.000Z",
    "usage": 12.5,
    "billed": true,
    "recordedBy": "...",
    "recordedAt": "...",
    "voided": null
  }
}
```

**400** the number is lower than the last reading, or the date is in the future or before the last reading. **409** that meter is already billed for the month of `readAt`.

## How a reading becomes a bill

`(this reading - last reading) x price`, rounded to a whole amount: (112.5 - 100) x 150 = 1875. The bill is due on the tenant's next [due day](billing.md#the-tenants-own-due-day), and the tenant sees both readings and the price in [`GET /me/bills`](billing.md).

| Situation | Bill |
| --- | --- |
| First reading of a meter, or a replaced meter | none; it is the starting point for the next one |
| The last reading was taken before the tenant's start date | none, so nobody pays for what someone else used. Read the meters on move-in day |
| The unit is empty, or the price is 0 | none |
| Anything else | one per meter and month |

Two people reading the same meter at once are handled one after the other, so usage is never billed twice.

## Correcting a mistake

```json
{ "reason": "Typed one digit too many" }
```

Readings are never edited or deleted. Voiding one removes its bill and keeps the reading, with who voided it, when and why; then send the right number.

**409** if it is not the latest reading of that meter, or if something has already been paid on its bill (also from the tenant's credit).
