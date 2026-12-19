# Reports API

Needs `Authorization: Bearer <accessToken>` and a membership (`X-Membership-Id`, see [auth](auth.md#choosing-a-membership-x-membership-id)).

### `GET /reports/rent?period=2027-01`

Permission `report:rent`: landlords see their assigned properties, property managers all of them. `period` defaults to the current month (UTC).

```json
{
  "period": "2027-01",
  "totals": {
    "rent": { "expected": 10000, "collected": 4000, "outstanding": 6000 },
    "serviceCharge": { "expected": 500, "collected": 0, "outstanding": 500 },
    "utilities": { "expected": 300, "collected": 0, "outstanding": 300 },
    "total": { "expected": 10800, "collected": 4000, "outstanding": 6800 },
    "deposits": { "expected": 0, "collected": 0, "outstanding": 0 }
  },
  "properties": [{ "id": "...", "name": "Sunrise Apartments", "rent": {}, "total": {} }]
}
```

Each property has the same five amounts as `totals` (shortened above).

- `expected` is what was billed for that month. Empty units are not billed, so they are not expected.
- `collected` is what has been paid **on that month's bills** so far, whenever the money arrived. January rent paid in February counts for January.
- `deposits` are not part of `total`: they are held for the tenant and may be paid back.
