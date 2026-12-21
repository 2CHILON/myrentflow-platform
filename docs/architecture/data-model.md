# Data model

MongoDB stores data as documents in collections. This is the planned set of collections; field lists show the important fields, not every one. All documents also have `_id`, `createdAt` and `updatedAt`.

Scope fields (`organizationId`, `propertyId`, `tenancyId`) are explained in [multi-tenancy](multi-tenancy.md).

## Entity relationships

```mermaid
erDiagram
  ORGANIZATION ||--o{ PROPERTY : owns
  ORGANIZATION ||--o{ MEMBERSHIP : grants
  ORGANIZATION ||--o{ INVITATION : sends
  USER ||--o{ MEMBERSHIP : holds
  PROPERTY ||--o{ UNIT : contains
  UNIT ||--o{ TENANCY : "let through"
  USER ||--o{ TENANCY : "rents as tenant"
  TENANCY ||--o{ CHARGE : billed
  TENANCY ||--o{ PAYMENT : pays
  PAYMENT ||--|| RECEIPT : produces
  UNIT ||--o{ METER_READING : measured
  TENANCY ||--o{ REPAIR_REQUEST : raises
  REPAIR_REQUEST ||--o{ REPAIR_COMMENT : discussed
  TENANCY ||--o| MOVE_OUT_REQUEST : ends
  USER ||--o{ NOTIFICATION : receives
  USER ||--o{ CALENDAR_NOTE : writes
```

## Collections

### Identity and access

| Collection | Key fields | Notes |
| --- | --- | --- |
| `users` | `email` (unique), `passwordHash`, `name`, `phone`, `emailVerified`, `mfaEnabled`, `mutedEmails[]`, `status` (`active` / `deleted`) | One per person, independent of organizations; kept when they move out (see [account lifecycle](multi-tenancy.md#account-lifecycle-moving-out-and-moving-on)). `deleted` keeps an empty record without personal details, because bills and receipts point to it. |
| `organizations` | `name`, `country`, `currency`, `lastReceiptNumber`, `staffVersion` | A management company or independent landlord. |
| `memberships` | `userId`, `organizationId`, `role`, `propertyIds[]`, `tenancyId`, `status` (`active` / `ended`), `endedAt`, `endedBy` | Links a user to an organization with a role and scope. `role` is one of `tenant`, `former_tenant`, `caretaker`, `landlord`, `property_manager`. |
| `rate_limits` | `_id` (limit and IP address), `hits`, `resetAt` | Shared by all running copies of the API. TTL index deletes counts when their time is over. |
| `auth_codes` | `userId`, `purpose` (`verify_email` / `mfa` / `reset_password` / `change_email` / `delete_account`), `codeHash`, `expiresAt` | TTL index deletes codes after expiry. |
| `refresh_tokens` | `userId`, `tokenHash`, `familyId`, `expiresAt`, `revokedAt` | Supports rotation and reuse detection. |

### Property and occupancy

| Collection | Key fields | Notes |
| --- | --- | --- |
| `properties` | `organizationId`, `name`, `location { address, city }`, `building { floors, unitsPerFloor }`, `defaults { rentAmount, depositAmount, serviceCharge }`, `utilities { waterRate, electricityRate, garbageFee }`, `rentDueDay` (1 to 28), `noticeDays` (default 30), `images[] { key, caption }`, `model3dKey` | `building` drives the generated 3D model; `defaults` apply to every unit without its own amount; `images` are photos (`key` in the photo bucket, `caption`, `uploadedBy`) and `model3dKey` an S3 object key. Who manages a property is recorded on memberships (`propertyIds`). |
| `units` | `organizationId`, `propertyId`, `doorNumber`, `floor`, `position`, `rentAmount`, `depositAmount`, `serviceCharge`, `meterVersion`, `status` (`vacant` / `occupied` / `notice_given`) | Unique on `propertyId + doorNumber`. Amounts are `null` unless the unit overrides the property default. `floor` (0 = ground) and `position` place the unit in the 3D model. |
| `tenancies` | `organizationId`, `propertyId`, `unitId`, `tenantUserId`, `startDate`, `moveOutDate`, `vacatedAt`, `terms { rentAmount, depositAmount, serviceCharge, rentDueDay, fees[] { label, amount } }`, `billedThrough` (last month billed), `ledgerVersion`, `status` (`active` / `notice_given` / `vacated` / `closed`) | The record that survives after the tenant leaves. `terms` are the amounts and due day agreed with this tenant, copied on acceptance; `fees` are paid once, with the first payment. A unique index allows one current tenancy per unit. `startDate` and `vacatedAt` also give tenant growth. `moveOutDate` is the agreed last day; no month after it is billed. `vacated` lasts while the deposit is being settled. |
| `invitations` | `organizationId`, `email`, `role`, `propertyIds[]`, `unitId`, `startDate`, `terms`, `status` (`pending` / `accepted` / `declined` / `cancelled` / `expired`), `expiresAt`, `invitedBy` | Adds a membership to a new or existing user. Matched on the signed-in user's confirmed email, so there is no secret token. One pending tenant invitation per unit. |

### Money

| Collection | Key fields | Notes |
| --- | --- | --- |
| `charges` | scope fields, `type` (`deposit` / `rent` / `service` / `water` / `electricity` / `garbage` / `fees`), `period`, `amount`, `amountPaid`, `dueDate`, `meter { previous, current, usage, rate }`, `items[] { label, amount }` (one-off fees) | One per bill line; unique on `tenancyId + type + period`, so nobody is billed twice. Paid, partly paid or unpaid is worked out from the amounts, not stored. |
| `payments` | scope fields, `amount`, `method` (`mpesa` / `bank` / `deposit`), `phone`, `status` (`pending` / `unconfirmed` / `confirmed` / `failed`, and without a prompt `reported` / `rejected` / `reversed` / `reversal`), `failureReason`, `checkoutRequestId`, `callbackTokenHash`, `connectionId`, `reportedCode`, `paidOn`, `lastNotifiedAt`, `recordedBy`, `recordedByName`, `reversalOf`, `mpesaReceipt` (unique among confirmed payments), `receiptNumber`, `confirmedAt`, `allocations[] { chargeId, type, period, amount }`, `unallocated`, `refunded` | Confirmed by the Daraja callback, by asking Safaricom when it does not arrive, or by staff. Never edited or deleted: a mistake is cancelled by a `reversal` entry. `unallocated` is the tenant's credit; `refunded` is credit paid back at move-out. `deposit` payments are bills paid from the deposit at move-out. One pending payment per tenancy. |
| `payment_accounts` | `organizationId`, `propertyId` (`null` = the organization's default), `kind` (`till` / `paybill`), `number`, `storeNumber`, `encryptedKeys`, `hasKeys`, `connectionId`, `testRequestId`, `verifiedAt`, `updatedBy` | Where rent is paid. Unique on `organizationId + propertyId`. Keys are encrypted ([ADR-0006](adr/0006-encrypted-payment-keys.md)). |
| `meter_readings` | `organizationId`, `propertyId`, `unitId`, `type` (`water` / `electricity`), `value`, `readAt`, `usage`, `chargeId`, `recordedBy`, `voidedAt`, `voidedBy`, `voidReason` | Never edited or deleted: a mistake is voided with a reason. Garbage has no meter; it is a monthly fee. |

### Operations

| Collection | Key fields | Notes |
| --- | --- | --- |
| `repair_requests` | scope fields, `title`, `description`, `images[]`, `status` (`open` / `approved` / `in_progress` / `closed`), `reportedBy`, `estimatedCost`, `approvedCost`, `approvedBy`, `cost`, `resolution`, `closedAt`, `deletedAt` | `unitId` and `tenancyId` are `null` for a shared area, `tenancyId` also for an empty unit. Soft-deleted (`deletedAt`) so costs stay in reports. |
| `repair_comments` | `organizationId`, `propertyId`, `tenancyId`, `repairId`, `authorUserId`, `authorName`, `body` | Separate collection so threads can grow without limit. |
| `move_out_requests` | scope fields, `status` (`requested` / `scheduled` / `settling` / `completed` / `cancelled`), `moveOutDate`, `noticeDays`, `reason`, `requestedBy`, `requestedByName`, `refundTo { method, phone, bankName, accountName, accountNumber }`, `depositHeld`, `depositAssumed`, `deductions[] { reason, amount, addedByName }`, `settlement { lines[], credit, billsPaid, deductions, refund, stillOwed }`, `refund { method, code, paidOn }`, `completedBy`, `completedAt` | One in progress per tenancy. `settlement` is the breakdown as it was when the refund was recorded. A transaction code pays only one refund per organization. |
| `notifications` | `userId`, `organizationId`, `title`, `body`, `link { type, id }`, `createdAt`, `readAt` | Fan-out: one document per recipient, so everyone has their own unread marks. `organizationId` is `null` for calendar reminders. |
| `calendar_notes` | `userId`, `title`, `body`, `day` ("2027-01-31"), `remindAt`, `remindedAt` | Private: filtered by `userId` only, so it has no scope fields. |
| `audit_logs` | `organizationId`, `actorUserId`, `action`, `target`, `before`, `after`, `at` | Append-only. |

"Scope fields" means `organizationId`, `propertyId`, `unitId` and `tenancyId`.

## Money

Amounts are stored as **whole numbers** in the organization's currency (`organizations.currency`, default KES). Only the water and electricity prices per unit may have 2 decimals; the bill made from them is rounded. Integers avoid floating-point rounding errors (in JavaScript `0.1 + 0.2` is `0.30000000000000004`). Rents and charges are never hard-coded: each property has defaults and each unit can override them.

## Why separate collections instead of nesting?

MongoDB allows nesting, for example storing comments inside the repair document. We nest only small, bounded data (such as `location` or `terms`). Anything that grows without limit (comments, payments, readings) gets its own collection, because a single MongoDB document is capped at 16 MB and large arrays make every update slower.
