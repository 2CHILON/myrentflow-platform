# The rules for the scheduler and the alarms.

mock_provider "aws" {
  source = "./tests/mocks"
}
mock_provider "archive" {}

variables {
  alarm_email = "alarms@example.com"
}

run "every_job_is_scheduled" {
  assert {
    condition = toset(flatten([
      for s in aws_scheduler_schedule.jobs : jsondecode(s.target[0].input).jobs
    ])) == toset(["payments", "calendar", "moveOuts", "billing", "backup"])
    error_message = "A job without a schedule never runs on AWS."
  }

  assert {
    condition     = jsondecode(aws_iam_role_policy.scheduler.policy).Statement[0].Resource == aws_lambda_function.this["jobs"].arn
    error_message = "The scheduler may only start the jobs function."
  }
}

run "problems_reach_a_person" {
  assert {
    condition = alltrue([
      for a in concat(values(aws_cloudwatch_metric_alarm.errors), [aws_cloudwatch_metric_alarm.silence]) :
      a.alarm_actions == toset([aws_sns_topic.alarms.arn])
    ])
    error_message = "An alarm without an action only changes colour in the console."
  }

  assert {
    condition     = aws_cloudwatch_metric_alarm.silence.treat_missing_data == "breaching"
    error_message = "When the jobs stop, there are no numbers at all. That must count as a problem."
  }
}
