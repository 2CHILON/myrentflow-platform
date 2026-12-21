# Invitations and tenancies API

People join an organization by accepting an invitation sent to their email address. All endpoints need `Authorization: Bearer <accessToken>`; except for `/me/invitations`, they also act under a membership (`X-Membership-Id`, see [auth](auth.md#choosing-a-membership-x-membership-id)).

```mermaid
sequenceDiagram
  participant M as Landlord or manager
  participant API
  participant T as Tenant
  M->>API: POST /invitations/tenants (email, unit, start date)
  API-->>T: email
  T->>API: log in, or sign up with that email
  T->>API: GET /me/invitations
  T->>API: POST /me/invitations/:id/accept
  Note over API: one transaction: invitation accepted,<br/>unit occupied, tenancy and membership created
  T->>API: GET /me/home
```

The email contains no secret link. Only someone signed in with a **confirmed account for the invited address** can accept, so a forwarded email gives nobody access.

## Sending invitations

| Endpoint | Permission | Who |
| --- | --- | --- |
| `POST /invitations/tenants` | `tenant:invite` | landlords (their properties), property managers |
| `POST /invitations/staff` | `membership:manage` | property managers |
| `GET /invitations` | `tenant:invite` | landlords see tenant invitations for their properties; managers see all |
| `DELETE /invitations/:id` | `tenant:invite` | cancels a pending invitation, same visibility as the list |

What staff reach after joining is changed with the [staff API](staff.md). Sending is limited to 60 invitations per 15 minutes per IP address. The list returns the latest 200.

### `POST /invitations/tenants`

```json
{
  "email": "amina@example.com",
  "unitId": "...",
  "startDate": "2027-01-20",
  "rentAmount": 9500,
  "rentDueDay": 20,
  "fees": [{ "label": "Key fee", "amount": 1000 }]
}
```

- `rentAmount`, `depositAmount` and `serviceCharge` are optional; amounts left out are copied from the unit.
- `rentDueDay` (1 to 28) is the day of the month rent is due. Left out, it is the day of `startDate`, or the 28th after it. See [the tenant's own due day](billing.md#the-tenants-own-due-day).
- `fees` (optional, up to 10) are paid once, with the [first payment](billing.md#the-first-payment): a key fee, an agency fee. Each needs a `label` and an `amount` above 0.
- The start date may be in the past, for tenants who already live there. They pay no deposit and no fees.

**201**

```json
{
  "invitation": {
    "id": "...",
    "email": "amina@example.com",
    "role": "tenant",
    "propertyIds": ["..."],
    "unitId": "...",
    "startDate": "2027-01-01T00:00:00.000Z",
    "terms": {
      "rentAmount": 9500,
      "depositAmount": 10000,
      "serviceCharge": 500,
      "rentDueDay": 20,
      "fees": [{ "label": "Key fee", "amount": 1000 }]
    },
    "status": "pending",
    "expiresAt": "..."
  }
}
```

**404** unit outside your properties. **409** unit not vacant, or it already has a pending invitation.

### `POST /invitations/staff`

```json
{ "email": "joe@example.com", "role": "caretaker", "propertyIds": ["..."] }
```

`role` is `caretaker`, `landlord` or `property_manager`. Caretakers and landlords need at least one property; property managers reach the whole organization, so they take no `propertyIds`. Inviting someone again with the same role adds the new properties to their existing membership.

### Statuses

`pending` → `accepted`, `declined`, `cancelled` or `expired` (after 14 days). An expired invitation stops reserving the unit.

## Answering invitations

Only for the signed-in user's own email address.

| Endpoint | Result |
| --- | --- |
| `GET /me/invitations` | open invitations with organization, property and door names, and for a tenant the [first payment](billing.md#the-first-payment) they would make |
| `POST /me/invitations/:id/accept` | **200** `{ "membership": { "id", "role" } }` |
| `POST /me/invitations/:id/decline` | **204** |

**404** if the invitation is not yours or no longer open. **409** if the unit was taken in the meantime; nothing is changed.

## Tenancies

| Endpoint | Permission | Result |
| --- | --- | --- |
| `GET /me/home` | `tenancy:read` | the tenant's own tenancy, unit, images, property with its notice period (`noticeDays`), their own due day (`rentDueDay`), and the [first payment](billing.md#the-first-payment) until it is paid |
| `GET /tenancies` | `tenancy:read` | staff: tenancies in their properties, with tenant contacts (`email` is `null` after a tenant [deleted their account](account.md)); a tenant: only their own |
| `PATCH /tenancies/:id/terms` | `lease_terms:manage` | changes what a sitting tenant pays |

Former tenants can still open `GET /me/home`, with an empty `images` list.

### Advertised rent and agreed rent

A unit's rent is what the **next** tenant is offered. The amounts a tenant accepted are stored on their tenancy as `terms`, so changing a unit or property default never silently changes what a sitting tenant owes. To raise a sitting tenant's rent, change the tenancy:

```json
{ "rentAmount": 12000 }
```

`rentAmount`, `depositAmount`, `serviceCharge` and `rentDueDay` can be changed, each on its own. The change applies from the next bill.
