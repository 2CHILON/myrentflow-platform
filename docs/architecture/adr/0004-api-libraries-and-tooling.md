# ADR-0004: API libraries and tooling

- **Status:** Accepted
- **Date:** 2026-12-18

## Context

With Express chosen ([ADR-0002](0002-use-express-for-the-api.md)), the API still needs a database library, input validation, logging, testing and code-quality tools. Each choice should be mainstream, well documented and work with TypeScript.

## Options considered and decisions

| Need | Chosen | Alternatives | Why |
| --- | --- | --- | --- |
| MongoDB access | **Mongoose** | Native MongoDB driver, Prisma | Schemas, validation and middleware hooks in one place; hooks are where scope filters (ADR-0003) will be enforced. `strictQuery` rejects filters on unknown fields, so a typo can never silently drop a scope filter. |
| Validation | **Zod** | Joi, class-validator | TypeScript types are inferred from the schema, and the same schemas can be shared with the web app through `packages/shared`. |
| Logging | **Pino** (+ pino-http) | Winston, console | Fast structured JSON logs that CloudWatch can search; built-in redaction of secrets. |
| Testing | **Vitest** + Supertest | Jest | Runs TypeScript without extra setup and is fast; Supertest calls the Express app in memory without opening a port. |
| Security headers | **Helmet** | manual headers | Sensible defaults for a dozen HTTP security headers. |
| Lint and format | **ESLint** (typescript-eslint) + **Prettier** | Biome | Industry standard; Prettier handles style, ESLint handles mistakes. |
| TypeScript | **6.0** | 7.x | TypeScript 7 (the new native compiler) is not yet supported by typescript-eslint; revisit when it is. |
| Dev runner | **tsx** | ts-node, nodemon | Runs TypeScript directly with watch mode and no configuration. |

## Consequences

- The app is built by `createApp()` and started separately in `server.ts`, so tests exercise the real middleware stack without a network port or database.
- All errors flow to one error handler; unexpected errors return a generic 500 and are logged in full.
- CI runs lint, format check, typecheck, tests and build on every pull request.
