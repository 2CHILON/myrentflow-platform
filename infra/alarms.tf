# Sends an email when something goes wrong, and another one when it is fine again.

resource "aws_sns_topic" "alarms" {
  name = "myrentflow-alarms"
}

# AWS first sends an email with a link; alarms arrive only after a click on it.
resource "aws_sns_topic_subscription" "email" {
  topic_arn = aws_sns_topic.alarms.arn
  protocol  = "email"
  endpoint  = var.alarm_email
}

# Counts the problems that our code noticed and wrote to its log. The logger
# writes JSON, in which 50 means "error" and 60 "fatal".
resource "aws_cloudwatch_log_metric_filter" "errors" {
  for_each = local.functions

  name           = "myrentflow-${each.key}-errors"
  log_group_name = aws_cloudwatch_log_group.lambda[each.key].name
  pattern        = "{ $.level >= 50 }"

  metric_transformation {
    namespace     = "MyRentFlow"
    name          = "${each.key}-errors"
    value         = "1"
    default_value = "0" # for every other line, so that there is always a number
  }
}

# One alarm per function. It adds up what our code noticed, and the crashes that
# it could not notice itself, such as running out of time.
resource "aws_cloudwatch_metric_alarm" "errors" {
  for_each = local.functions

  alarm_name          = "myrentflow-${each.key}-errors"
  alarm_description   = "Something failed. The reason is in CloudWatch, log group /aws/lambda/myrentflow-${each.key}: search for { $.level >= 50 }."
  comparison_operator = "GreaterThanOrEqualToThreshold"
  threshold           = 1
  evaluation_periods  = 1
  treat_missing_data  = "notBreaching" # nobody visited, so nothing failed
  alarm_actions       = [aws_sns_topic.alarms.arn]
  ok_actions          = [aws_sns_topic.alarms.arn]

  metric_query {
    id          = "problems"
    label       = "Problems in 5 minutes"
    expression  = "noticed + crashed"
    return_data = true
  }

  metric_query {
    id = "noticed"
    metric {
      namespace   = "MyRentFlow"
      metric_name = "${each.key}-errors"
      period      = 300
      stat        = "Sum"
    }
  }

  metric_query {
    id = "crashed"
    metric {
      namespace   = "AWS/Lambda"
      metric_name = "Errors"
      dimensions  = { FunctionName = aws_lambda_function.this[each.key].function_name }
      period      = 300
      stat        = "Sum"
    }
  }
}

# The jobs run every minute. Silence means that the scheduler stopped, and then
# no bill is made and no error is written either.
resource "aws_cloudwatch_metric_alarm" "silence" {
  alarm_name          = "myrentflow-jobs-silent"
  alarm_description   = "No job has run for 15 minutes. Check the schedules in EventBridge Scheduler."
  namespace           = "AWS/Lambda"
  metric_name         = "Invocations"
  dimensions          = { FunctionName = aws_lambda_function.this["jobs"].function_name }
  statistic           = "Sum"
  period              = 300
  evaluation_periods  = 3
  comparison_operator = "LessThanThreshold"
  threshold           = 1
  treat_missing_data  = "breaching" # here, no number at all is the problem
  alarm_actions       = [aws_sns_topic.alarms.arn]
  ok_actions          = [aws_sns_topic.alarms.arn]
}
