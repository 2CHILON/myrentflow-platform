# ADR-0009: Run the API on AWS Lambda behind CloudFront

- **Status:** Accepted
- **Date:** 2026-12-20

## Context

MyRentFlow goes online with a budget of almost nothing, few visitors at first and no domain. We want to pay only while the app is used.

## Options considered

1. **ECS Fargate with a load balancer**: the API runs unchanged and never has a cold start. It costs about USD 36 a month even when nobody visits.
2. **Lambda, one request at a time** (an "event function"): free for our size, scales by itself and needs no load balancer. The first request after a quiet time is slow, and nothing can run between requests.
3. **Lambda Web Functions**: runs a normal web server on Lambda. Memory is also billed while a copy waits for requests, and we found no free amount in its documentation.

## Decision

**Option 2.** One address from CloudFront serves the web app, and everything under `/api` goes to the Lambda function. Two functions are made from the same packed code: `api` for requests and `jobs` for the scheduler.

## Consequences

- The web app and the API share one address. The `SameSite=Strict` cookie of [ADR-0005](0005-session-tokens.md) works without a domain of our own.
- `src/server.ts` still starts the API as a normal program, so developers notice nothing and moving to a container later stays easy.
- Nothing may be left running after an answer: work has to be awaited, or be a job.
- What copies must share lives in the database, such as the login limits.
- The function's own address is public. CloudFront proves itself with a secret header (`ORIGIN_SECRET`). CloudFront can also sign requests itself, but the signature takes the place of the `Authorization` header, which carries our access token.
- The indexes are made by a job after each new version, not at every start.
- The password library is compiled, so the package is made for Linux on Intel or AMD. GitHub runs the packed API on such a computer for every pull request. Lambda's cheaper ARM computers would be a small change.
