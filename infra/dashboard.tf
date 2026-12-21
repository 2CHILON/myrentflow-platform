# One page of charts in CloudWatch: how busy the app is, how fast it answers,
# and what fails. How to read it: docs/operations/monitoring.md

locals {
  api_function  = aws_lambda_function.this["api"].function_name
  jobs_function = aws_lambda_function.this["jobs"].function_name

  # How fast the API answered. p50: a usual visitor. p99: the slowest 1 in 100.
  api_speed_threshold_ms = 3000
}

# A cold start is the first request on a new copy of the function: Lambda loads
# the code first, and that time is not in "Duration". Lambda writes it into the
# REPORT line at the end of such a request, as "Init Duration".
resource "aws_cloudwatch_log_metric_filter" "cold_starts" {
  for_each = local.functions

  name           = "myrentflow-${each.key}-cold-starts"
  log_group_name = aws_cloudwatch_log_group.lambda[each.key].name
  pattern        = "\"Init Duration\""

  metric_transformation {
    namespace     = "MyRentFlow"
    name          = "${each.key}-cold-starts"
    value         = "1"
    default_value = "0"
  }
}

resource "aws_cloudwatch_dashboard" "app" {
  dashboard_name = "myrentflow"

  dashboard_body = jsonencode({
    widgets = [
      {
        type   = "text"
        x      = 0
        y      = 0
        width  = 24
        height = 2
        properties = {
          markdown = "## MyRentFlow\nTimes are in milliseconds (1000 = 1 second). **p50**: a usual request. **p99**: only 1 in 100 was slower. How to read this page: `docs/operations/monitoring.md` in the repository."
        }
      },
      {
        type   = "metric"
        x      = 0
        y      = 2
        width  = 12
        height = 7
        properties = {
          title  = "API: how fast it answers (ms)"
          region = var.region
          view   = "timeSeries"
          period = 300
          metrics = [
            ["AWS/Lambda", "Duration", "FunctionName", local.api_function, { stat = "p50", label = "p50" }],
            ["...", { stat = "p90", label = "p90" }],
            ["...", { stat = "p99", label = "p99" }],
          ]
          annotations = {
            horizontal = [{ label = "Alarm", value = local.api_speed_threshold_ms, color = "#d13212" }]
          }
          yAxis = { left = { min = 0 } }
        }
      },
      {
        type   = "metric"
        x      = 12
        y      = 2
        width  = 12
        height = 7
        properties = {
          title  = "API: requests and problems (per 5 minutes)"
          region = var.region
          view   = "timeSeries"
          period = 300
          stat   = "Sum"
          metrics = [
            ["AWS/Lambda", "Invocations", "FunctionName", local.api_function, { label = "Requests" }],
            ["MyRentFlow", "api-errors", { label = "Errors our code noticed", color = "#d13212" }],
            ["AWS/Lambda", "Errors", "FunctionName", local.api_function, { label = "Crashes", color = "#ff7f0e" }],
            ["MyRentFlow", "api-cold-starts", { label = "Cold starts", color = "#9467bd" }],
          ]
          yAxis = { left = { min = 0 } }
        }
      },
      {
        type   = "metric"
        x      = 0
        y      = 9
        width  = 8
        height = 6
        properties = {
          title  = "Jobs: how long a run took (ms)"
          region = var.region
          view   = "timeSeries"
          period = 300
          metrics = [
            ["AWS/Lambda", "Duration", "FunctionName", local.jobs_function, { stat = "p50", label = "p50" }],
            ["...", { stat = "Maximum", label = "Longest" }],
          ]
          yAxis = { left = { min = 0 } }
        }
      },
      {
        type   = "metric"
        x      = 8
        y      = 9
        width  = 8
        height = 6
        properties = {
          title  = "Jobs: runs and problems (per 5 minutes)"
          region = var.region
          view   = "timeSeries"
          period = 300
          stat   = "Sum"
          metrics = [
            ["AWS/Lambda", "Invocations", "FunctionName", local.jobs_function, { label = "Runs" }],
            ["MyRentFlow", "jobs-errors", { label = "Errors our code noticed", color = "#d13212" }],
            ["AWS/Lambda", "Errors", "FunctionName", local.jobs_function, { label = "Crashes", color = "#ff7f0e" }],
          ]
          yAxis = { left = { min = 0 } }
        }
      },
      {
        type   = "metric"
        x      = 16
        y      = 9
        width  = 8
        height = 6
        properties = {
          title  = "Waiting for a free copy (per 5 minutes)"
          region = var.region
          view   = "timeSeries"
          period = 300
          stat   = "Sum"
          metrics = [
            ["AWS/Lambda", "Throttles", "FunctionName", local.api_function, { label = "API" }],
            ["...", local.jobs_function, { label = "Jobs" }],
          ]
          yAxis = { left = { min = 0 } }
        }
      },
      {
        type   = "metric"
        x      = 0
        y      = 15
        width  = 24
        height = 6
        properties = {
          # CloudFront reports from us-east-1, whatever region the rest is in.
          title  = "Visitors at the front door (CloudFront)"
          region = "us-east-1"
          view   = "timeSeries"
          period = 300
          metrics = [
            ["AWS/CloudFront", "Requests", "Region", "Global", "DistributionId", aws_cloudfront_distribution.app.id, { stat = "Sum", label = "Requests" }],
            [".", "5xxErrorRate", ".", ".", ".", ".", { stat = "Average", label = "Server errors (%)", yAxis = "right", color = "#d13212" }],
            [".", "4xxErrorRate", ".", ".", ".", ".", { stat = "Average", label = "Not found or refused (%)", yAxis = "right", color = "#ff7f0e" }],
          ]
          yAxis = { left = { min = 0 }, right = { min = 0, max = 100 } }
        }
      },
    ]
  })
}

# An email when the slowest requests stay slow: p99 above 3 seconds in three
# 5-minute periods in a row. With fewer than about 20 requests in a period,
# p99 says little, so such a period does not count.
resource "aws_cloudwatch_metric_alarm" "slow" {
  alarm_name                            = "myrentflow-api-slow"
  alarm_description                     = "The slowest 1 in 100 API requests took more than ${local.api_speed_threshold_ms / 1000} seconds for 15 minutes. See the dashboard \"myrentflow\" in CloudWatch, and docs/operations/monitoring.md."
  namespace                             = "AWS/Lambda"
  metric_name                           = "Duration"
  dimensions                            = { FunctionName = local.api_function }
  extended_statistic                    = "p99"
  period                                = 300
  evaluation_periods                    = 3
  comparison_operator                   = "GreaterThanThreshold"
  threshold                             = local.api_speed_threshold_ms
  treat_missing_data                    = "notBreaching" # no visitors, nothing slow
  evaluate_low_sample_count_percentiles = "ignore"
  alarm_actions                         = [aws_sns_topic.alarms.arn]
  ok_actions                            = [aws_sns_topic.alarms.arn]
}
