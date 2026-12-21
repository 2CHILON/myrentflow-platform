# Alarms

AWS sends an email when something fails, and another one when it is fine again. Described in [`infra/alarms.tf`](../../infra/alarms.tf).

| Alarm | Goes off when |
| --- | --- |
| `myrentflow-api-errors` | a request failed on our side: a crash, a database that does not answer, an email that Gmail refused, or a payment confirmation that does not fit |
| `myrentflow-jobs-errors` | bills, payment checks, reminders, move-outs or the nightly backup failed |
| `myrentflow-jobs-silent` | no job has run for 15 minutes |
| `myrentflow-api-slow` | the slowest 1 in 100 requests took more than 3 seconds for 15 minutes ([monitoring](../operations/monitoring.md)) |

A mistake by a visitor, such as a wrong password, is not an error and sends nothing.

## When an email arrives

1. Open **CloudWatch** in the AWS console, in the Region Ireland, then **Log groups**.
2. Open `/aws/lambda/myrentflow-api` or `/aws/lambda/myrentflow-jobs`, then **Search all log streams**.
3. Search for `{ $.level >= 50 }`. `msg` says what failed, `err.message` why.
4. If nothing is found, the function crashed before it could write. Search for `"Task timed out"` or `"Runtime"`, with the quotation marks.

Jobs repair themselves: the next round does what the last one missed. Only the backup has to wait until the next night, so [make a copy by hand](backups.md#make-a-copy-now). One email followed by an "OK" needs no action.

## Who gets the emails

The address is in `infra/terraform.tfvars`, which is not in git. After a change and `terraform apply`, AWS sends an email with a link to confirm it. Nothing arrives before that click.

## Test the alarm

```bash
aws cloudwatch set-alarm-state --profile myrentflow --alarm-name myrentflow-jobs-errors --state-value ALARM --state-reason "Test"
```

The email arrives within a few minutes. The alarm goes back to "OK" by itself.
