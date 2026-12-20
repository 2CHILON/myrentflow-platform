# Multi-tenancy and data isolation

"Multi-tenant" in software means one running system serves many separate customers. In MyRentFlow there are two levels of separation, and both must hold:

1. **Between organizations.** A property management company or an independent landlord is an *organization*. No user of one organization can ever reach another organization's data.
2. **Within an organization.** A tenant sees only their own tenancy; a caretaker sees only the properties they are assigned to; a landlord sees only the properties they own; a property manager sees every property of the organization.

The decision behind this design is recorded in [ADR-0003](adr/0003-shared-database-with-scoped-access.md).

## Hierarchy

```mermaid
flowchart TD
  ORG[Organization] --> P1[Property: Sunrise Apartments, Nairobi]
  ORG --> P2[Property: Lakeview Homes, Kisumu]
  P1 --> U1[Unit A-01]
  P1 --> U2[Unit A-02]
  U1 --> LZ1[Tenancy 2025-2026<br/>status: Vacated]
  U1 --> LZ2[Tenancy 2026-<br/>status: Active]
```

- An **organization** owns properties.
- A **property** (house, building, estate) has a name, a location and many units.
- A **unit** has a door number and its rates; it outlives every tenant who lives in it.
- A **tenancy** links one tenant to one unit for a period. Bills, payments, repairs and the deposit refund belong to the tenancy, which is why a tenant's history survives after they leave and the unit can be re-let.

## Who can see what: scope

A user's access is defined by **memberships**. Each membership says: in organization *X*, this user has role *R*, limited to scope *S*.

| Role | Scope | Can see |
| --- | --- | --- |
| Tenant | one tenancy | their tenancy, its unit and property summary, their bills, payments, repairs and notifications |
| Former tenant | one vacated tenancy (read-only) | the same records, frozen; no house images, 3D model or live property data |
| Caretaker | listed properties | those properties, their units, tenancies, repairs and rent notifications |
| Landlord | properties they own | as caretaker, plus financial reports and approvals |
| Property manager | whole organization | every property of the organization |

One person can hold several memberships (for example a caretaker who is also a tenant elsewhere). They choose the active one after login, and every request is evaluated against that one membership only.

## How isolation is enforced

Isolation is **enforced on the server, by default, in one place**. It must never depend on a developer remembering to add a filter.

1. **Every document carries `organizationId`.** Documents below the property level also carry `propertyId`, and tenant-owned documents carry `tenancyId`. These fields are indexed.
2. **Scoped data access.** Route handlers do not call the database models directly. They use a repository created per request from the user's resolved scope, which automatically adds `{ organizationId, propertyId: { $in: allowed } }` (or `{ tenancyId }` for tenants) to every read, update and delete.
3. **IDs are never trusted alone.** Fetching `/repairs/:id` loads the repair *within scope*. An ID from another organization returns `404 Not Found`, not `403 Forbidden`, so attackers cannot even confirm the record exists.
4. **Writes stamp scope from the server.** `organizationId`, `propertyId` and `tenancyId` on new documents come from the resolved scope, never from the request body.
5. **Private data is owner-only.** Calendar notes are filtered by `userId` only; no role, including property manager, can read them.
6. **Tests prove it.** Each feature branch adds cross-tenant tests: two organizations and two tenants are seeded, and every endpoint is called with the wrong user to assert it fails.

## In code

| Piece | File | Job |
| --- | --- | --- |
| Permission table | `packages/shared/src/access.ts` | which role may do what (shared with the web app) |
| `resolveScope` | `apps/api/src/modules/access/scope.ts` | turns the active membership into a `Scope`: organization, properties or tenancy |
| `requirePermission` | `apps/api/src/middleware/authorize.ts` | route guard: checks the permission and attaches the scope to the request |
| `scopedRepository` | `apps/api/src/modules/access/scoped-repository.ts` | the only way to query tenant data: every filter is combined with the scope using `$and` |

A route therefore looks like this:

```ts
router.post('/repairs/:id/approve', authenticate, requirePermission('repair:approve'), async (req, res) => {
  const repairs = scopedRepository(RepairModel, currentScope(req), { property: 'propertyId', tenancy: 'tenancyId' });
  const repair = await repairs.getById(req.params.id); // 404 if outside the scope
  // ...
});
```

The client chooses the membership a request acts under with the `X-Membership-Id` header (optional when the user has only one). The server checks that the membership belongs to the signed-in user and is active.

## Account lifecycle: moving out and moving on

The key idea is to separate **who you are** from **where you live**:

- A **user** (email, password, MFA) belongs to the person. It is never owned by a landlord and is never deleted automatically.
- A **membership** and a **tenancy** belong to one organization and one unit. These are what change when someone moves.

It works like a student changing schools: the student keeps one identity and their old transcripts, the new school cannot read the old school's files, and the old school keeps its records.

```mermaid
stateDiagram-v2
  [*] --> Active: invited and accepted
  Active --> NoticeGiven: tenant requests to leave
  NoticeGiven --> Active: cancelled
  NoticeGiven --> Vacated: last day is over
  Vacated --> Closed: deposit settled, refund recorded
  Closed --> [*]
```

| Tenancy stage | What the tenant sees |
| --- | --- |
| Active | Live house: images, bills, rates, payments, repairs, notifications. |
| Notice given | As above, plus the move-out date. |
| Vacated | A banner: *"You vacated Unit A-01, Sunrise Apartments on 31 Jan 2027"*. A status card: *"We are processing your deposit refund"*. All their records for that tenancy, read-only. **No** images, 3D model or live property data. The membership role becomes `former_tenant`. |
| Closed | The refund notification is the last one for that tenancy. All the user's sessions are signed out (refresh tokens revoked). |

**After closing**, the person can still log in with the same credentials. With no active tenancy they land on a "My homes" page that lists past tenancies as read-only history and lets them accept an invitation to a new home.

**Moving to a new home** (with the same or another organization): the new landlord or property manager invites the person by email. If the email already has an account, a new membership is added to the **same user**. The new organization's scope covers only the new tenancy, so it can never see the old one, and the old organization never sees the new one.

**Deleting an account** only happens when the person asks, and not while they live somewhere, wait for a deposit or are an organization's only property manager. Their profile, calendar notes, notifications and login are removed. The records an organization needs (bills, payments, receipts, repairs) stay, with "Deleted user" as the tenant. What someone did as staff keeps their name, so a receipt always says who recorded it. See [own account](../api/account.md).
