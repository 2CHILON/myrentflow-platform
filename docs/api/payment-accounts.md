# Payment accounts API

Where the rent goes. Each landlord or company is paid into its **own** M-Pesa Till or Paybill, so MyRentFlow never holds rent.

All endpoints need `Authorization: Bearer <accessToken>`, a membership (`X-Membership-Id`, see [auth](auth.md#choosing-a-membership-x-membership-id)) and the permission `payment_account:manage`, which only owners and property managers have.

| Endpoint | Result |
| --- | --- |
| `GET /payment-accounts` | every account of the organization |
| `PUT /payment-accounts` | sets the account of a property, or the organization's default |
| `POST /payment-accounts/:id/test` | sends a KES 1 prompt into the account |
| `POST /payment-accounts/:id/test/result` | asks Safaricom for the result; `paid` switches prompts on |
| `DELETE /payment-accounts/:id` | deletes the account and its keys; payments and receipts stay |

A tenant pays into their property's own account if it has one, otherwise into the organization's default. A management company can so send each landlord's rent to that landlord.

## Two ways to connect

| | With Daraja keys | Number only |
| --- | --- | --- |
| Tenant | gets a PIN prompt | pays the number in M-Pesa, then [reports the code](payments.md#paying-without-a-prompt) |
| Confirmed by | Safaricom, in seconds | the landlord or caretaker |
| Bills, receipts, history | the same | the same |

### `PUT /payment-accounts`

```json
{
  "propertyId": "...",
  "kind": "till",
  "number": "555111",
  "storeNumber": "700700",
  "keys": { "consumerKey": "...", "consumerSecret": "...", "passkey": "..." }
}
```

- Without `propertyId` it is the default for the organization.
- `kind` is `till` or `paybill`. A Till with keys also needs its `storeNumber`.
- Without `keys` staff record the payments.
- Every call **replaces the whole account**. Send the keys again when changing anything else, or they are removed.

**200**

```json
{
  "account": {
    "id": "...",
    "propertyId": "...",
    "kind": "till",
    "number": "555111",
    "storeNumber": "700700",
    "mode": "needs_test",
    "verifiedAt": null,
    "updatedAt": "..."
  }
}
```

`mode` is `manual` (no keys), `needs_test` (keys saved; works like `manual` until the test is paid) or `automatic`. The keys are never sent back, not even in part.

**409** a tenant is paying at this moment, or the server has no `PAYMENT_KEYS_SECRET`.

### `POST /payment-accounts/:id/test`

```json
{ "phone": "0712345678" }
```

**202**. Enter the PIN on that phone, then call `POST /payment-accounts/:id/test/result` until `test` is no longer `pending`:

```json
{ "test": "paid", "reason": null, "account": { "mode": "automatic" } }
```

The KES 1 goes into the account being tested, so also check that it arrived there. **502** Safaricom did not accept the numbers or keys.

## Protection

Someone who changes the Till can redirect the rent.

- Only owners and property managers can change it.
- Every change is emailed to all of them, and to the landlords whose rent it is, with the name of who did it.
- Keys are encrypted, and the encryption key is not in the database: see [ADR-0006](../architecture/adr/0006-encrypted-payment-keys.md).
- Outside production only Safaricom's sandbox is used, so no real money can move.

## When a landlord leaves

Delete the account: its keys are gone at once. They should also revoke the keys on the Daraja portal. Payments and receipts stay, for them and for their tenants.
