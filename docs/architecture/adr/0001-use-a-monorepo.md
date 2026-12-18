# ADR-0001: Use a monorepo with npm workspaces

- **Status:** Accepted
- **Date:** 2026-12-18

## Context

MyRentFlow has a backend API and a web frontend now, and an Android client later. All of them must agree on the same roles, permissions and data shapes; a mismatch could expose one tenant's data to another.

## Options considered

1. **Separate repositories** per app: independent histories and deploys, but shared types must be published as a package or copied, and one feature often needs coordinated PRs in several repos.
2. **Monorepo** with npm workspaces: all apps in one repository, with shared code in `packages/shared` imported directly.

## Decision

Use a single monorepo. Apps live in `apps/` (`api`, `web`, later `android`) and shared TypeScript code in `packages/`, linked with npm workspaces.

## Consequences

- Roles, permissions and validation schemas are defined once and used by both API and web.
- One PR can change the API and the web app together.
- CI must run only the checks relevant to what changed as the repo grows.
- The Kotlin Android app cannot import TypeScript directly; it will rely on the API's OpenAPI spec.
