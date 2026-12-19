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

### `GET /reports/repairs?period=2027-01`

Permission `report:repair_costs`: landlords see their assigned properties, property managers all of them.

```json
{
  "period": "2027-01",
  "totals": { "repairs": 3, "cost": 7500 },
  "properties": [{ "id": "...", "name": "Sunrise Apartments", "repairs": 3, "cost": 7500 }]
}
```

Counts [repairs](repairs.md) **closed** in that month (UTC). Without `period` it covers everything since the beginning. Deleted repairs still count, because the money was spent.

### `GET /reports/refunds?period=2027-01`

Permission `moveout:approve`: landlords see their assigned properties, property managers all of them.

```json
{
  "period": "2027-01",
  "totals": { "moveOuts": 1, "deposits": 10000, "usedForBills": 0, "deductions": 5000, "refunded": 5000 },
  "properties": [{ "id": "...", "name": "Sunrise Apartments", "moveOuts": 1, "deposits": 10000, "usedForBills": 0, "deductions": 5000, "refunded": 5000 }],
  "refunds": [
    {
      "moveOutId": "...",
      "propertyId": "...",
      "doorNumber": "101",
      "tenantName": "Tom Tenant",
      "deposit": 10000,
      "deductions": [{ "reason": "Wall switches", "amount": 5000 }],
      "refunded": 5000,
      "method": "mpesa",
      "transactionCode": "TLJ7REFUND",
      "paidOn": "2027-01-31T00:00:00.000Z",
      "recordedBy": "Liz Landlord",
      "completedAt": "..."
    }
  ]
}
```

Counts [move-outs](move-outs.md) **completed** in that month (UTC), so a refund appears once the landlord has recorded it. Without `period` it covers everything since the beginning.

`refunded` can be more than the deposit (the tenant had paid ahead), and `deductions` can be more than was held (the tenant still owes the rest).
