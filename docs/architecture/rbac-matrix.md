# Role-based access control (RBAC) matrix

RBAC means permissions are granted to **roles**, and users get permissions by holding a role. The API checks a **permission** (for example `repair:approve`), never a role name, so changing what a role may do means editing one table in [`packages/shared/src/access.ts`](../../packages/shared/src/access.ts), not hunting through route handlers. That file is the source of truth; its tests check it against this page.

A permission answers *"may this role do this kind of action?"*. **Scope** (see [multi-tenancy](multi-tenancy.md)) answers *"on which records?"*. Both checks must pass.

Legend: ✅ allowed within scope · 👁️ read-only · ➖ not allowed

| Permission | Tenant | Former tenant | Caretaker | Landlord | Property manager | Req. |
| --- | :-: | :-: | :-: | :-: | :-: | --- |
| `profile:manage` (own) | ✅ | 👁️ | ✅ | ✅ | ✅ | TEN-04 |
| `calendar:manage` (own, private) | ✅ | ➖ | ✅ | ✅ | ✅ | TEN-10 |
| `tenancy:read` | ✅ own | 👁️ own | ✅ | ✅ | ✅ | TEN-05 |
| `charge:read` (bills, rates) | ✅ own | 👁️ own | ✅ | ✅ | ✅ | TEN-06, TEN-07 |
| `payment:create` (pay rent) | ✅ own | ➖ | ➖ | ➖ | ➖ | TEN-08 |
| `payment:read` / `receipt:read` | ✅ own | 👁️ own | ✅ | ✅ | ✅ | TEN-08, CAR-06, LAN-05 |
| `payment:confirm` (confirm, record, reverse) | ➖ | ➖ | ✅ | ✅ | ✅ | TEN-08 |
| `payment_account:manage` (Till or Paybill) | ➖ | ➖ | ➖ | ➖ | ✅ | TEN-08 |
| `repair:read` (costs: staff only) | ✅ own | 👁️ own | ✅ | ✅ | ✅ | TEN-09, TEN-13 |
| `repair:create` | ✅ own | ➖ | ✅ | ✅ | ✅ | TEN-09 |
| `repair:comment` | ✅ own | ➖ | ✅ | ✅ | ✅ | TEN-09, CAR-04 |
| `repair:update` (status, resolve) | ➖ | ➖ | ✅ | ✅ | ✅ | CAR-04 |
| `repair:approve` (a cost) | ➖ | ➖ | ➖ | ✅ | ✅ | PMG-05 |
| `repair:delete` | ➖ | ➖ | ➖ | ✅ | ✅ | LAN-09 |
| `moveout:read` (money: not for caretakers) | ✅ own | 👁️ own | ✅ | ✅ | ✅ | TEN-13, TEN-14 |
| `moveout:request` | ✅ own | ➖ | ➖ | ➖ | ➖ | TEN-11 |
| `moveout:refund_details` (where the refund goes) | ✅ own | ✅ own | ➖ | ➖ | ➖ | TEN-12 |
| `moveout:approve` (early notice, deductions, refund, refund report) | ➖ | ➖ | ➖ | ✅ | ✅ | LAN-06 |
| `account:close` (end a tenancy) | ➖ | ➖ | ➖ | ✅ | ✅ | LAN-07 |
| `property:read` (catalog) | 👁️ own unit | ➖ | ✅ | ✅ | ✅ | LAN-04 |
| `property:upload_media` | ➖ | ➖ | ✅ | ✅ | ✅ | CAR-05 |
| `property:view_3d` | ➖ | ➖ | ➖ | ✅ | ✅ | LAN-08 |
| `stats:occupancy` (tenants, growth, vacancies) | ➖ | ➖ | ✅ | ✅ | ✅ | CAR-01, CAR-02, LAN-02 |
| `report:rent` | ➖ | ➖ | ➖ | ✅ | ✅ | LAN-01 |
| `report:repair_costs` | ➖ | ➖ | ➖ | ✅ | ✅ | LAN-03 |
| `meter:read` | ➖ | ➖ | ➖ | ➖ | ✅ | PMG-02 |
| `meter:record` | ➖ | ➖ | ✅ | ✅ | ✅ | TEN-06 |
| `tenant:invite` | ➖ | ➖ | ➖ | ✅ | ✅ | PMG-03 |
| `membership:manage` (assign people) | ➖ | ➖ | ➖ | ➖ | ✅ | PMG-03 |
| `lease_terms:manage` | ➖ | ➖ | ➖ | ➖ | ✅ | PMG-04 |
| `property:manage` (create, edit) | ➖ | ➖ | ➖ | ➖ | ✅ | PMG-03 |

## Notifications

Notifications are not a permission but a routing rule: an event is delivered to every user whose scope covers the record, except the person who caused it. See [notifications](../api/notifications.md).

| Event | Tenant | Caretaker | Landlord | Property manager |
| --- | :-: | :-: | :-: | :-: |
| Rent paid | ✅ receipt | ✅ | ✅ | ✅ |
| Payment to confirm | ➖ | ✅ | ✅ | ✅ after 3 days |
| Payment account changed | ➖ | ➖ | ✅ | ✅ |
| Repair created or commented | ✅ own | ✅ | ✅ | ✅ |
| Repair approved or closed | ✅ own | ✅ | ✅ | ✅ |
| Repair cost to approve | ➖ | ➖ | ✅ | ✅ |
| Move-out requested | ✅ own | ✅ | ✅ | ✅ |
| Deposit refunded | ✅ (last notification) | ➖ | ✅ | ✅ |

## Open points

- Whether landlords should also read meters (`meter:read`) is not in the notes; currently property manager only.
