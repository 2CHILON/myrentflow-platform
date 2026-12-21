# Repairs API

Tenants report problems, staff fix them, and both talk in one comment thread. All endpoints need `Authorization: Bearer <accessToken>` and act under a membership (`X-Membership-Id`, see [auth](auth.md#choosing-a-membership-x-membership-id)). Anything out of reach answers **404**.

| Endpoint | Permission | Who |
| --- | --- | --- |
| `GET /repairs?propertyId=&status=` | `repair:read` | the latest 200: a tenant's own, or those of the properties staff can reach |
| `GET /repairs/:id` | `repair:read` | one repair with its comments; tenants who moved out keep this |
| `POST /repairs` | `repair:create` | tenants and staff |
| `POST /repairs/:id/comments` | `repair:comment` | tenants and staff |
| `PUT /repairs/:id/estimate` | `repair:update` | staff |
| `POST /repairs/:id/approve` | `repair:approve` | landlords, property managers |
| `POST /repairs/:id/start` | `repair:update` | staff |
| `POST /repairs/:id/close` | `repair:update` | staff |
| `DELETE /repairs/:id` | `repair:delete` | landlords, property managers |

### `POST /repairs`

```json
{ "title": "Leaking tap", "description": "The kitchen tap drips all night" }
```

A tenant's repair is always for their own home. Staff add `unitId`, or only `propertyId` for a shared area such as the stairs. If someone lives in the unit, they see the repair too.

**201**

```json
{
  "repair": {
    "id": "...",
    "propertyId": "...",
    "unitId": "...",
    "title": "Leaking tap",
    "description": "The kitchen tap drips all night",
    "images": [],
    "status": "open",
    "reportedBy": "Tom Tenant",
    "createdAt": "...",
    "resolution": null,
    "closedAt": null,
    "costs": { "estimated": 2500, "approved": 0, "approvedBy": null, "needsApproval": true, "final": null }
  }
}
```

`costs` is sent to **staff only**, never to tenants. Comments are read by everyone involved, so staff should not write costs there. See [photos](#photos).

## Steps

```mermaid
stateDiagram-v2
  [*] --> open
  open --> in_progress: start (free)
  open --> approved: approve the cost
  approved --> in_progress: start
  open --> closed
  approved --> closed
  in_progress --> closed
```

| Request | Body |
| --- | --- |
| `PUT /repairs/:id/estimate` | `{ "estimatedCost": 2500 }` |
| `POST /repairs/:id/approve` | `{ "amount": 2500 }`, the estimate the approver is looking at |
| `POST /repairs/:id/start` | none |
| `POST /repairs/:id/close` | `{ "cost": 2500, "resolution": "Replaced the tap" }` (`resolution` optional) |

## When approval is needed

Only when a repair costs money.

- A free repair can start and close without approval.
- With an estimate above what is approved, work cannot start (**409**) until a landlord or property manager approves it.
- If the estimate changed after the approver looked, the approval is refused (**409**), so nobody approves an amount they have not seen.
- A repair cannot be closed for more than the approved amount (**409**): update the estimate and ask again.
- A landlord or property manager who enters a cost approves it at the same time.

If two people change a repair at the same moment, the first wins and the other gets **409**.

## Deleting

A deleted repair is hidden from everyone, but its cost stays in the [repair cost report](reports.md#get-reportsrepairsperiod2027-01).

## Emails

| Event | Who gets it (never the person who did it) |
| --- | --- |
| New repair, new comment, approved, closed | the tenant, caretakers, landlords and property managers |
| Approval needed | landlords and property managers |

## Photos

A repair has up to 4 photos, added by staff and by the tenant who reported it, until the repair is closed. Everyone who sees the repair sees its photos. `mayAddPhotos` in every repair says whether the person asking may add one.

| Endpoint | Body | Answer |
| --- | --- | --- |
| `POST /repairs/:id/photos/uploads` | | **201** `{ uploadId, url, fields }`; **403** for others; **409** when closed or full |
| `POST /repairs/:id/photos` | `{ uploadId, caption? }` | **201** `{ photo }` |
| `DELETE /repairs/:id/photos/:photoId` | | **204**; only staff and whoever added the photo |

How uploads work: [photos](../deployment/photos.md).
