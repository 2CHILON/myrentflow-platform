# What the functions may do on AWS: read their settings and write their logs.
# Everything that is not listed here is forbidden.

data "aws_caller_identity" "current" {}

locals {
  here       = "${var.region}:${data.aws_caller_identity.current.account_id}" # this Region, this account
  parameters = "arn:aws:ssm:${local.here}:parameter"
}

resource "aws_iam_role" "lambda" {
  name = "myrentflow-lambda"

  # Who may use this role: only the Lambda service.
  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Action    = "sts:AssumeRole"
      Principal = { Service = "lambda.amazonaws.com" }
    }]
  })
}

resource "aws_iam_role_policy" "lambda" {
  name = "settings-and-logs"
  role = aws_iam_role.lambda.id

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Effect = "Allow"
        Action = "ssm:GetParametersByPath"
        Resource = [ # the folder itself, and what is in it
          "${local.parameters}${local.settings_path}",
          "${local.parameters}${local.settings_path}/*",
        ]
      },
      {
        Effect   = "Allow"
        Action   = ["logs:CreateLogStream", "logs:PutLogEvents"]
        Resource = "arn:aws:logs:${local.here}:log-group:/aws/lambda/myrentflow-*"
      },
    ]
  })
}
