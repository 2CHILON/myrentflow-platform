# The API on AWS Lambda

Why Lambda: [ADR-0009](../architecture/adr/0009-run-the-api-on-lambda.md). Creating the AWS services is described step by step when we reach that part.

```mermaid
flowchart LR
  B[Browser] --> CF[CloudFront]
  CF -- "/" --> S3[(Web app files)]
  CF -- "/api + secret" --> API[Function: api]
  EB[EventBridge Scheduler] -- "jobs" --> JOBS[Function: jobs]
  PS[Parameter Store] -. "settings, at a cold start" .-> API & JOBS
  API & JOBS --> DB[(MongoDB Atlas)]
```

## The life of a copy

1. **Cold start:** Lambda starts a copy. It fetches the settings, loads the code and connects to the database on its first request.
2. **Request:** the copy handles one request at a time. More requests at once get more copies.
3. **Frozen:** between requests nothing runs and nothing is billed. The database connection is kept, the Gmail connection is closed.
4. **Gone:** after a quiet time Lambda removes the copy.

## The two functions

Both come from `npm run build:lambda -w @myrentflow/api`, which packs the API into `apps/api/dist/lambda`.

| Function | Handler | Called by |
| --- | --- | --- |
| `api` | `api.handler` | CloudFront, for addresses that start with `/api` |
| `jobs` | `jobs.handler` | EventBridge Scheduler |

| Event for `jobs` | When |
| --- | --- |
| `{ "jobs": ["payments", "calendar"] }` | every minute |
| `{ "jobs": ["moveOuts"] }` | every hour |
| `{ "jobs": ["billing"] }` | every 6 hours |
| `{ "jobs": ["prepareDatabase"] }` | once after each new version, before anyone uses it |

Every job can run twice, or at the same time as another copy, without doing anything twice. When a job fails, the call counts as failed: AWS tries again and an alarm can go off.

## Settings

Set on the functions themselves: `NODE_ENV=production`, `SETTINGS_PATH=/myrentflow/production`, `API_BASE_PATH=/api`.

Kept in Parameter Store under `/myrentflow/production/`, secrets as `SecureString`:

| Name | Value |
| --- | --- |
| `MONGODB_URI` | the Atlas address |
| `JWT_ACCESS_SECRET` | a new one, not the one from a developer's computer |
| `PAYMENT_KEYS_SECRET` | a new one, with a safe copy outside AWS |
| `GMAIL_USER`, `GMAIL_APP_PASSWORD` | the account that sends emails |
| `ORIGIN_SECRET` | at least 32 random characters, the same as in CloudFront |
| `CORS_ORIGINS` | the CloudFront address |
| `MPESA_CALLBACK_BASE_URL` | the CloudFront address followed by `/api` |

Changed settings are read at the next cold start.

CloudFront must send `x-origin-secret`, and pass on `CloudFront-Viewer-Address`. Without the second one, all visitors share one login limit.

## Try it without AWS

```bash
npm run lambda:try
```

This packs the API and calls it the way Lambda does, with a throw-away database, and shows how long each call takes.
