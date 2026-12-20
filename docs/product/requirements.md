# Product requirements

This document captures what MyRentFlow must do for each role. It is the reference for every feature branch; if a feature is not traceable to a line here, add the line first.

Requirement IDs (for example `TEN-04`) are used in PRs, tests and the [RBAC matrix](../architecture/rbac-matrix.md).

## Core principle

MyRentFlow is **one global platform serving many organizations**. Access control is strict: a user can only ever see the data their role and their assigned properties or tenancy allow. One tenant can never see another tenant's data. See [multi-tenancy](../architecture/multi-tenancy.md).

## Roles

Roles are cumulative from caretaker upward: a landlord has every caretaker permission and more, and a property manager has every landlord permission across all properties of the organization.

```mermaid
flowchart LR
  T[Tenant] -. separate, own data only .- C
  C[Caretaker / Agency] --> L[Landlord] --> PM[Property Manager]
```

## Tenant

| ID | Requirement |
| --- | --- |
| TEN-01 | Sign up and log in with email and password. |
| TEN-02 | Confirm the email address with a one-time code sent by email. |
| TEN-03 | Multi-factor authentication (MFA) at login with an emailed one-time code. |
| TEN-04 | View and update their profile and personal records. |
| TEN-05 | See their house (property) and door (unit) number. |
| TEN-06 | See their water, electricity and garbage bills. |
| TEN-07 | See house rates (rent and service charges). |
| TEN-08 | Pay rent by M-Pesa (bank transfer to be added later), and receive a notification and a receipt for each payment. |
| TEN-09 | Request repairs; each repair has a comment thread with the property staff. |
| TEN-10 | Keep a private calendar with notes and reminders that no one else can see. |
| TEN-11 | Request to leave (give notice), subject to the deposit refund policy. |
| TEN-12 | The deposit refund is the last notification they receive for that tenancy. By default the refund goes back by the method the deposit was paid with (M-Pesa to M-Pesa, bank to bank), but the tenant can switch it to the other method before it is paid. |
| TEN-13 | After vacating, a banner shows that they vacated (unit, property, date). They keep read-only access to all their records for that tenancy (bills, payments, receipts, repairs) but see no house images, 3D model or live property data. |
| TEN-14 | While the deposit is being processed, they see a "We are processing your deposit refund" status. |
| TEN-15 | Once the refund is completed, all their sessions are signed out. The account is **not deleted**: the same credentials still work, and the tenancy is marked **Vacated** while the unit's record stays. |
| TEN-16 | The same account can later be invited to a new tenancy, with any organization on the platform; past tenancies stay visible to the tenant as read-only history but are never visible to the new landlord. |
| TEN-17 | A tenant can ask to delete their own account; personal details are then removed, while financial records the organization must keep by law are kept with the tenant's name anonymised. |

## Caretaker / Agency

| ID | Requirement |
| --- | --- |
| CAR-01 | See the number of tenants and tenant growth over time for assigned properties. |
| CAR-02 | See the number of empty versus filled units. |
| CAR-03 | Receive all notifications about repairs and rent for assigned properties. |
| CAR-04 | Resolve tenant cases (comment on, update and close repair requests). |
| CAR-05 | Upload new images of houses and rooms. |
| CAR-06 | Receive rent payment notifications. |

## Landlord

Has every caretaker permission for the properties they own, plus:

| ID | Requirement |
| --- | --- |
| LAN-01 | See rent reports per house: house name, total expected, amount collected. |
| LAN-02 | See apartment status: how many units are filled and how many will soon be empty (notice given). |
| LAN-03 | See repair costs as a flat total. |
| LAN-04 | See the house catalog. |
| LAN-05 | Review tenant rent payment notifications. |
| LAN-06 | Approve deposit refunds. |
| LAN-07 | Close tenant accounts. |
| LAN-08 | View the house as a 3D model: first a generated block model (floors and units coloured by status); later, optionally, an uploaded `.glb` model. |
| LAN-09 | Open, close and delete repair requests. |
| LAN-10 | Print a "Rent in" report of the money received in a month or between two dates, and choose what is on it: who paid, services subtracted, deposits, repair costs, what is still to be paid. |

## Property Manager

Has every landlord permission across **all** properties of the organization, in any location, plus:

| ID | Requirement |
| --- | --- |
| PMG-01 | See each property's name, location and statistics on one clean dashboard. |
| PMG-02 | See water, electricity and garbage meters per property and unit. |
| PMG-03 | Manage relationships: assign landlords and caretakers to properties, and tenants to units. |
| PMG-04 | Set leasing terms (rent, deposit, notice period, refund policy). |
| PMG-05 | Approve repair requests. |
| PMG-06 | Print the "Rent in" report (LAN-10) for the whole portfolio or some properties, with each property's amount and a grand total. |

## Non-functional requirements

| ID | Requirement |
| --- | --- |
| NFR-01 | Strict data isolation between organizations and between tenants, enforced on the server and covered by automated tests. |
| NFR-02 | Passwords hashed with a slow algorithm (bcrypt or argon2); secrets never committed. |
| NFR-03 | Every state-changing action that affects money or access (payments, refunds, account closure) is recorded in an audit log. |
| NFR-04 | Runs within the AWS free tier and about USD 150 of credits during development. |
| NFR-05 | The API is documented (OpenAPI) so the web and future Android clients use the same contract. |
| NFR-06 | Responsive web UI that works on phones. |

## Decisions on earlier open questions

1. **Vacated tenants (TEN-13 to TEN-17).** Accounts are never deleted automatically. A person's login belongs to them, not to a landlord, the way a student keeps one identity when moving between schools. See [account lifecycle](../architecture/multi-tenancy.md#account-lifecycle-moving-out-and-moving-on).
2. **Payments (TEN-08).** M-Pesa first (STK Push through Safaricom's Daraja API). Bank transfer is designed for but added later; how bank payments are confirmed will be decided then.
3. **3D models (LAN-08).** Phase 1 generates a block model from the property's floors and units, so no upload is needed. Phase 2 allows uploading a `.glb` file. See [3D models](../architecture/overview.md#3d-house-models).
4. **Deposit refunds (TEN-12).** Refunds default to the method the deposit was paid with, and the tenant can switch between M-Pesa and bank before the refund is paid.
5. **Tenants who already live there.** A tenant whose start date is before the month they join MyRentFlow gets a full bill for the current month only: no older rent and no deposit bill, because those were settled before. See [how bills are made](../api/billing.md#how-bills-are-made).
6. **Who receives the rent.** Each landlord or company uses its own M-Pesa Till or Paybill, so MyRentFlow never holds anyone's rent.
