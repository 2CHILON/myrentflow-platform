# ADR-0003: Shared database with server-enforced scoped access

- **Status:** Accepted
- **Date:** 2026-12-18

## Context

MyRentFlow serves many organizations from one deployment, and within each organization a tenant must never see another tenant's data. We need a way to separate data that is secure, affordable on the MongoDB Atlas free tier, and simple enough to apply consistently.

## Options considered

1. **Database per organization**: strongest separation, but each new organization needs a new database and connection, migrations run many times, and Atlas free-tier limits are quickly reached.
2. **Collection per organization**: similar drawbacks, plus collection counts grow without bound.
3. **Shared database, shared collections, every document tagged with `organizationId`** (and `propertyId` / `tenancyId` where relevant), with all queries going through a scoped data-access layer that adds those filters automatically.

## Decision

Use option 3. Scope is resolved from the user's membership on every request, and route handlers can only reach the database through repositories built from that scope. New documents get their scope fields from the server, never from the request body. Records outside scope return 404.

## Consequences

- One database to operate, back up and migrate; fits the free tier.
- Isolation depends on the scoped data-access layer, so it must be small, heavily tested and the *only* path to the database. Every feature adds cross-tenant tests.
- Indexes start with `organizationId` to keep scoped queries fast.
- If a large customer later needs physical separation, the same scope fields allow moving their data to a dedicated database.
