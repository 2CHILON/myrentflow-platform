# Monitoring: is the app fast, and is it working?

Everything below is on one page in CloudWatch, the dashboard **myrentflow** ([`infra/dashboard.tf`](../../infra/dashboard.tf)). Its link:

```bash
cd infra
terraform output -raw dashboard_url
```

Sign in to AWS first. The charts show the last 3 hours; change that at the top right.

## Percentiles: p50, p90, p99

Line up all requests of 5 minutes from fastest to slowest:

| | Means | Tells you |
| --- | --- | --- |
| **p50** (the median) | half were faster | what a usual visitor feels |
| **p90** | 9 in 10 were faster | what a visitor on a bad day feels |
| **p99** | 99 in 100 were faster | what the unluckiest visitors feel |

An average hides the slow ones: 99 requests of 0.1 seconds and one of 10 seconds average 0.2 seconds, but someone waited 10 seconds. p99 shows it.

## The charts

| Chart | Normal | Worth a look |
| --- | --- | --- |
| **API: how fast it answers** | p50 under 0.3 seconds; p99 under 1.5 seconds | p99 near the red line (3 seconds) |
| **API: requests and problems** | errors and crashes at 0; a few cold starts after quiet spells | any error or crash: the reason is in the log |
| **Jobs: how long a run took** | a few seconds; the backup at 2 a.m. takes longer | the longest run near 120 seconds, the limit |
| **Jobs: runs and problems** | 5 runs every 5 minutes | a gap: the scheduler stopped (the "jobs-silent" alarm also emails) |
| **Waiting for a free copy** | 0 | above 0: Lambda reached its limit of copies running at once |
| **Visitors at the front door** | server errors at 0 % | server errors above 0 %: the API failed or CloudFront could not reach it |

**Cold starts:** a request that finds no warm copy of the API waits about a second while Lambda loads the code. That time is not in "Duration", so the speed chart does not show it; the cold-start count does. After a quiet night, the first visitor gets one.

## Alarms

Every alarm emails the address in `infra/terraform.tfvars`, once when it starts and once when it is fine again.

| Alarm | When | First step |
| --- | --- | --- |
| `myrentflow-api-errors`, `myrentflow-jobs-errors` | anything failed | open the log group named in the email; search `{ $.level >= 50 }` |
| `myrentflow-jobs-silent` | no job ran for 15 minutes | EventBridge Scheduler: are the schedules enabled? |
| `myrentflow-api-slow` | p99 above 3 seconds for 15 minutes | the dashboard: many cold starts, a slow database, or slow M-Pesa? |

The slow alarm ignores 5-minute periods with too few requests to say anything, so one slow request on a quiet night sends no email.

## When something went wrong

Write a [postmortem](postmortems/README.md).

## Costs

Free within the AWS free tier: 3 dashboards, 10 alarms and 10 custom metrics. MyRentFlow uses 1 dashboard, 4 alarms and 4 custom metrics.
