# Stats API

### `GET /stats/occupancy`

Filled and empty units, tenant count and tenant growth. Needs `Authorization: Bearer <accessToken>`, acts under a membership (`X-Membership-Id`, see [auth](auth.md#choosing-a-membership-x-membership-id)) and requires `stats:occupancy`: caretakers and landlords get their assigned properties, property managers the whole organization.

| Query | Default | Meaning |
| --- | --- | --- |
| `propertyId` | all in reach | only this property; **404** if it is out of reach |
| `months` | 12 | months of growth, 1 to 36, ending with the current month |

**200**

```json
{
  "totals": { "units": 42, "filled": 38, "vacant": 4, "soonEmpty": 2, "occupancyPercent": 90, "tenants": 38 },
  "properties": [
    { "id": "...", "name": "Sunrise Apartments", "location": { "city": "Nairobi" }, "units": 42, "filled": 38, "vacant": 4, "soonEmpty": 2, "occupancyPercent": 90, "tenants": 38 }
  ],
  "growth": [
    { "month": "2026-12", "movedIn": 3, "movedOut": 1, "tenants": 38 }
  ]
}
```

| Field | Meaning |
| --- | --- |
| `filled` | occupied units, including those under notice |
| `soonEmpty` | units under notice; also counted in `filled` |
| `tenants` | tenancies whose start date has passed and that have not been vacated. A unit accepted with a future start date is already `filled`, but its tenant is not counted until that date |
| `growth[].tenants` | tenants at the end of the month, or now for the current month |

Growth is calculated from move-in and move-out dates (months in UTC), so no monthly snapshots are stored. Units go under notice, and tenancies get a move-out date, through the `tenant-lifecycle` branch; until then `soonEmpty` and `movedOut` stay at 0.
