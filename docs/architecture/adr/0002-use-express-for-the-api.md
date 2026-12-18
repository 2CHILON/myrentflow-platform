# ADR-0002: Use Express for the API

- **Status:** Accepted
- **Date:** 2026-12-18

## Context

The API needs an HTTP framework for Node.js and TypeScript. It must support middleware for authentication, permission checks and validation, and be easy to learn and to find help for.

## Options considered

1. **Express**: the most widely used Node.js framework; huge ecosystem of middleware (helmet, rate limiting, cookie parsing) and learning material. Express 5 adds native support for `async` route handlers. Slower than Fastify in benchmarks, which does not matter at this project's scale.
2. **Fastify**: faster, with built-in schema validation and good TypeScript support, but a smaller ecosystem and more concepts (plugins, encapsulation) to learn first.
3. **NestJS**: opinionated and structured, but heavy for a learning project and hides how the request pipeline works.

## Decision

Use Express 5 with TypeScript. Validation is done with shared schemas from `packages/shared`, so the same rules apply on the web client.

## Consequences

- Middleware order (authenticate, resolve scope, authorize, validate) is explicit and visible in code.
- We must add our own structure (folders per feature, central error handler), since Express does not impose one.
- If performance ever becomes a constraint, route handlers written as plain functions can be moved to another framework.
