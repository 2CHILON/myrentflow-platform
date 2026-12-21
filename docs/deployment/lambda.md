# The API on AWS Lambda

Why Lambda: [ADR-0009](../architecture/adr/0009-run-the-api-on-lambda.md). How the AWS services are created: [Terraform](terraform.md).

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
| `{ "jobs": ["backup"] }` | every night at 2:00, Nairobi time: see [backups](backups.md) |
| `{ "jobs": ["prepareDatabase"] }` | once after each new version, before anyone uses it |

Every job can run twice, or at the same time as another copy, without doing anything twice. When a job fails, the call counts as failed: AWS tries once more, and an [alarm](alarms.md) sends an email. The times are in [`infra/scheduler.tf`](../../infra/scheduler.tf).

## Settings

[`infra/lambda.tf`](../../infra/lambda.tf) sets `NODE_ENV`, `SETTINGS_PATH`, `API_BASE_PATH`, `BACKUP_BUCKET` and `PHOTO_BUCKET` on the functions themselves. Secrets never go there, because everyone who can open the Lambda console can read them.

Secrets are encrypted (`SecureString`) in Parameter Store under `/myrentflow/production/`:

| Name | Who fills it in |
| --- | --- |
| `MONGODB_URI` | by hand: the address of a database user that can only use the production database |
| `GMAIL_USER`, `GMAIL_APP_PASSWORD` | by hand: the account that sends emails |
| `JWT_ACCESS_SECRET` | Terraform, random, not kept in the state |
| `PAYMENT_KEYS_SECRET` | Terraform, random, not kept in the state. **Keep a copy in a password manager:** if it is lost, every landlord must enter their M-Pesa keys again |
| `ORIGIN_SECRET` | Terraform, random. CloudFront needs the same value, so this one is in the state |

Terraform also stores `CORS_ORIGINS` and `MPESA_CALLBACK_BASE_URL` there, made from the CloudFront address. They are no secrets.

Changed settings are read at the next cold start.

CloudFront sends two headers with every request to the API: `x-origin-secret`, and `x-viewer-ip` with the visitor's address. Without the second one, all visitors would share one login limit. See [CloudFront](cloudfront.md).

## Put a new version online

From the repository root:

```bash
npm run build:lambda
cd infra
terraform apply
```

Terraform uploads the code only when it changed. Then create the missing indexes:

```bash
aws lambda invoke --profile myrentflow --function-name myrentflow-jobs --cli-binary-format raw-in-base64-out --payload file://prepare-database.json answer.json
```

The answer is in `answer.json`. If something fails, the reason is in CloudWatch, in the log groups `/aws/lambda/myrentflow-api` and `/aws/lambda/myrentflow-jobs`. Logs are deleted after 30 days.

## Who can reach the database

Lambda calls from addresses that change, so Atlas has to accept every address (`0.0.0.0/0`). What protects the database is the login and the encrypted connection: a long random password, for a user that can only read and write the production database.

## Try it without AWS

```bash
npm run lambda:try
```

This packs the API and calls it the way Lambda does, with a throw-away database, and shows how long each call takes.
