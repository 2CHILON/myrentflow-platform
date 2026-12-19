# MyRentFlow

> A multi-tenant property management platform connecting tenants, caretakers, landlords and property managers in one place.

**Status:** early development. This README is a placeholder and will be replaced with full documentation at the end of the project.

## What it does

- **Tenants** see their house and unit, utility bills and rates, pay rent, get receipts, request repairs and manage move-out.
- **Caretakers / agencies** track occupancy, handle repair and rent notifications, and upload property images.
- **Landlords** see rent reports, occupancy forecasts, repair costs and approve refunds.
- **Property managers** oversee many properties across locations, meters, leasing terms and approvals.

Every user sees only the data their role and property allow.

## Design notes

- **Tenants who already live in a unit:** when a landlord moves an existing tenant onto MyRentFlow, the first bill is the full current month. Older rent and the deposit are not billed, because they were settled before. New tenants pay the deposit and only the days left in their first month. See [how bills are made](docs/api/billing.md#how-bills-are-made).

## Repository layout

| Path | Purpose |
| --- | --- |
| `apps/api` | Node.js + TypeScript backend |
| `apps/web` | React + TypeScript + Vite + Tailwind web app |
| `packages/shared` | Types, roles and validation shared by API and web |
| `infra` | AWS infrastructure |
| `docs` | Product, architecture and operations documentation ([index](docs/README.md)) |

## Tech stack

Node.js, TypeScript, MongoDB Atlas, JWT with role-based access control, React, Vite, Tailwind CSS, AWS (S3, SES, CloudWatch).
