# The alarm clock: wakes the function "jobs", because Lambda sleeps when nobody visits.
# What the jobs do: apps/api/src/jobs/jobs.ts. All of them may run twice without harm.

locals {
  schedules = {
    every-minute  = { when = "rate(1 minute)", jobs = ["payments", "calendar"] }
    every-hour    = { when = "rate(1 hour)", jobs = ["moveOuts"] }
    every-6-hours = { when = "rate(6 hours)", jobs = ["billing"] }
    every-night   = { when = "cron(0 2 * * ? *)", jobs = ["backup"] } # at 2:00
  }
}

resource "aws_scheduler_schedule" "jobs" {
  for_each = local.schedules

  name                         = "myrentflow-${each.key}"
  schedule_expression          = each.value.when
  schedule_expression_timezone = "Africa/Nairobi"

  flexible_time_window {
    mode = "OFF" # on time, not "some time around it"
  }

  target {
    arn      = aws_lambda_function.this["jobs"].arn
    role_arn = aws_iam_role.scheduler.arn
    input    = jsonencode({ jobs = each.value.jobs })
  }
}

# The scheduler hands the work over and does not wait. When a job fails, Lambda
# tries it once more; after that, the next round does.
resource "aws_lambda_function_event_invoke_config" "jobs" {
  function_name                = aws_lambda_function.this["jobs"].function_name
  maximum_retry_attempts       = 1
  maximum_event_age_in_seconds = 300
}

# --- What the scheduler may do: start this one function, nothing else ---

resource "aws_iam_role" "scheduler" {
  name = "myrentflow-scheduler"

  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Action    = "sts:AssumeRole"
      Principal = { Service = "scheduler.amazonaws.com" }
      # Only for schedules in our own account.
      Condition = { StringEquals = { "aws:SourceAccount" = data.aws_caller_identity.current.account_id } }
    }]
  })
}

resource "aws_iam_role_policy" "scheduler" {
  name = "start-the-jobs"
  role = aws_iam_role.scheduler.id

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect   = "Allow"
      Action   = "lambda:InvokeFunction"
      Resource = aws_lambda_function.this["jobs"].arn
    }]
  })
}
