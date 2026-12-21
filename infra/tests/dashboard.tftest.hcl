# The rules for the dashboard and the speed alarm.

mock_provider "aws" {
  source = "./tests/mocks"
}
mock_provider "archive" {}

variables {
  alarm_email = "alarms@example.com"
}

run "the_dashboard_shows_p50_and_p99" {
  assert {
    condition = length([
      for m in jsondecode(aws_cloudwatch_dashboard.app.dashboard_body).widgets[1].properties.metrics :
      m if contains(["p50", "p99"], try(m[length(m) - 1].stat, ""))
    ]) == 2
    error_message = "The speed chart must show a usual request and the slowest ones."
  }
}

run "slow_answers_reach_a_person" {
  assert {
    condition     = aws_cloudwatch_metric_alarm.slow.extended_statistic == "p99" && aws_cloudwatch_metric_alarm.slow.threshold == 3000
    error_message = "The alarm watches the slowest 1 in 100, above 3 seconds."
  }

  assert {
    condition     = aws_cloudwatch_metric_alarm.slow.alarm_actions == toset([aws_sns_topic.alarms.arn])
    error_message = "An alarm without an action only changes colour in the console."
  }

  assert {
    condition     = aws_cloudwatch_metric_alarm.slow.evaluate_low_sample_count_percentiles == "ignore"
    error_message = "One slow request on a quiet night is not a problem worth an email."
  }
}
