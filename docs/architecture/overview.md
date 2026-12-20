# Architecture overview

MyRentFlow is a single API serving several clients. All business rules and all access control live in the API; clients only display what the API returns.

## System diagram

```mermaid
flowchart TB
  subgraph Clients
    WEB[Web app<br/>React + Vite + Tailwind]
    AND[Android app<br/>Kotlin + Compose<br/><i>later</i>]
  end

  subgraph AWS
    CF[CloudFront<br/>one https address]
    API[API on Lambda<br/>Node.js + TypeScript + Express]
    S3[(S3<br/>house images, 3D models)]
    CW[CloudWatch<br/>logs and alarms]
  end

  DB[(MongoDB Atlas<br/>shared cluster)]
  MAIL[Gmail<br/>email codes, notifications]

  WEB -- HTTPS + JWT --> CF
  AND -- HTTPS + JWT --> CF
  CF -- /api --> API
  API --> DB
  API -- pre-signed URLs --> S3
  WEB -- upload / download via pre-signed URL --> S3
  API --> MAIL
  API --> CW
```

## Components

| Component | Responsibility |
| --- | --- |
| **Web app** (`apps/web`) | Role-specific dashboards. Holds no secrets and makes no access decisions. |
| **API** (`apps/api`) | Authentication, authorization, business rules, data access. The only component that talks to the database. |
| **Shared package** (`packages/shared`) | Roles, permissions, request/response types and validation schemas used by both API and web. |
| **MongoDB Atlas** | Stores all application data in one shared database; every document is scoped to an organization (see [multi-tenancy](multi-tenancy.md)). |
| **S3** | Stores images and 3D models. Files are uploaded and downloaded directly by the browser using short-lived pre-signed URLs issued by the API, so large files never pass through the API. |
| **Gmail** | Sends email confirmation codes, MFA codes and notification emails, up to 500 a day. Amazon SES replaces it once there is a domain to send from ([ADR-0008](adr/0008-send-email-through-gmail.md)). |
| **CloudWatch** | Collects API logs; alarms on error spikes. |

## Request lifecycle

Every API request passes through the same pipeline, in this order:

1. **Authenticate**: verify the JWT access token and load the user.
2. **Resolve scope**: load the user's memberships to know which organization, properties, units or tenancy they may access.
3. **Authorize**: check the route's required permission against the user's role (see [RBAC matrix](rbac-matrix.md)).
4. **Validate**: check the request body and parameters against the shared schema.
5. **Execute**: run the business logic through scoped data access, which always filters by the resolved scope.
6. **Audit**: record money- and access-related actions.

## Authentication flow

```mermaid
sequenceDiagram
  participant U as User
  participant API
  participant Gmail
  U->>API: POST /auth/login (email, password)
  API->>Gmail: send 6-digit MFA code
  API-->>U: 200 { mfaToken }
  U->>API: POST /auth/mfa (mfaToken, code)
  API-->>U: 200 { accessToken (15 min), refreshToken (cookie) }
```

- **Access tokens** are short-lived JWTs sent in the `Authorization` header.
- **Refresh tokens** are long-lived, stored in an `httpOnly` cookie and rotated on each use so a stolen token can be detected.
- One-time codes are hashed in the database and expire automatically after 10 minutes.

## Payments

| Method | How it works | Confirmation |
| --- | --- | --- |
| M-Pesa | The API asks Safaricom's Daraja API to send an STK Push prompt to the tenant's phone; the tenant enters their PIN. | Automatic: Safaricom calls our callback URL, which confirms the payment and numbers the receipt. If that call never arrives, the API asks Safaricom. |
| M-Pesa, number only | For landlords who do not connect Daraja keys: the tenant pays the Till or Paybill in M-Pesa and reports the code. | The landlord or caretaker checks their M-Pesa statement and confirms it. |
| Bank transfer *(later)* | The tenant pays using their unit's reference. | To be decided when added: staff confirmation or a bank API. |

Payments are only ever marked paid by the server (callback or staff confirmation), never by the client. Payment methods sit behind one common interface, so adding bank transfer later does not change the rest of the system.

**Deposit refunds** go back by the method the deposit was paid with by default (M-Pesa to M-Pesa, bank to bank). The tenant can switch the refund method and destination (phone number or bank account) any time before the refund is paid. Today deposits are paid by M-Pesa, so that is the default.

MyRentFlow does not send refunds itself. The landlord pays from their own M-Pesa or bank and records the amount and transaction code ([moving out](../api/move-outs.md)). Automatic payouts (Daraja B2C) would mean storing keys that can **send** money out of a landlord's account, which is a much greater risk than the keys stored now ([ADR-0006](adr/0006-encrypted-payment-keys.md)).

## 3D house models

**Phase 1: generated block model.** A property stores its building shape (number of floors, units per floor), and each unit stores its floor and position. The web app draws the building with Three.js (through React Three Fiber): a seven-storey rectangle split into unit boxes, each coloured by status (occupied, vacant, notice given). Clicking a unit opens its details. No files are uploaded, the model always matches live data, and it costs nothing to store.

**Phase 2: uploaded model (optional).** A landlord or property manager uploads a `.glb` file (the compact, single-file form of the glTF 3D format):

1. The web app asks the API for a pre-signed S3 upload URL; the API checks `property:upload_media`, the file type and a size limit (for example 25 MB).
2. The browser uploads straight to a private S3 bucket.
3. The API records the S3 key on the property and serves the model through a short-lived download URL.
4. Units in the model are named after their door numbers, so status colours from Phase 1 can be applied to the uploaded model too.

## Hosting

The API runs on AWS Lambda behind CloudFront ([ADR-0009](adr/0009-run-the-api-on-lambda.md), [how it works](../deployment/lambda.md)). The cost estimate follows in `docs/deployment/cost-budget.md`.
