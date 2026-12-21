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
    "fees": { "expected": 0, "collected": 0, "outstanding": 0 },
    "total": { "expected": 10800, "collected": 4000, "outstanding": 6800 },
    "deposits": { "expected": 0, "collected": 0, "outstanding": 0 }
  },
  "properties": [{ "id": "...", "name": "Sunrise Apartments", "rent": {}, "total": {} }]
}
```

Each property has the same six amounts as `totals` (shortened above).

- `expected` is what was billed for that month. Empty units are not billed, so they are not expected.
- `collected` is what has been paid **on that month's bills** so far, whenever the money arrived. January rent paid in February counts for January.
- `fees` are one-off fees paid with a [first payment](billing.md#the-first-payment), such as a key fee. They are part of `total`.
- `deposits` are not part of `total`: they are held for the tenant and may be paid back.

### `GET /reports/received?from=2027-01-01&to=2027-01-31`

Permission `report:rent`: landlords see their assigned properties, property managers all of them. Both days are required and both count. The "Rent in" report that can be printed is made from this.

```json
{
  "from": "2027-01-01",
  "to": "2027-01-31",
  "properties": [
    {
      "id": "...",
      "name": "Sunrise Apartments",
      "received": 14000,
      "rent": 12000,
      "serviceCharge": 500,
      "water": 900,
      "electricity": 0,
      "garbage": 300,
      "fees": 0,
      "paidAhead": 300,
      "deposits": 12000,
      "outstanding": 5000,
      "repairs": 2500,
      "payments": [
        {
          "id": "...",
          "paidAt": "2027-01-05T00:00:00.000Z",
          "doorNumber": "101",
          "tenantName": "Tom Tenant",
          "mpesaReceipt": "TLJ7ABC123",
          "amount": 14000
        }
      ]
    }
  ]
}
```

- It counts the **day the money arrived**: January rent paid on 3 February is in February. `GET /reports/rent` counts the month of the bill instead, so the two can differ.
- Days start at midnight in Kenya, as on an M-Pesa statement.
- `received` is `rent`, `serviceCharge`, `water`, `electricity`, `garbage`, `fees` and `paidAhead` together. The printed report keeps one-off fees with the rent, because both are the landlord's income. `deposits` are apart, because they are held for the tenant. The amounts in `payments` leave deposits out too, so they add up to `received`.
- `paidAhead` is not used for a bill yet. Once a new bill uses it, the same report shows it under that bill's kind; `received` stays the same.
- Reversed payments are left out. So are bills paid from a deposit when a tenant moves out: no money arrived then.
- `outstanding` is what is still to be paid now, for bills due up to the last day. `repairs` is the cost of repairs closed in these days.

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
