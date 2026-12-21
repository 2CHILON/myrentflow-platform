# Lets GitHub put new code online after a merge, without any AWS key stored on
# GitHub. How it works: docs/deployment/github.md

variable "github_repository" {
  description = "The only repository that may log in, as owner/name."
  type        = string
  default     = "2CHILON/myrentflow-platform"
}

# AWS trusts the login tokens that GitHub signs. A token says which repository
# and which branch asked for it, and lasts a few minutes.
resource "aws_iam_openid_connect_provider" "github" {
  url            = "https://token.actions.githubusercontent.com"
  client_id_list = ["sts.amazonaws.com"]
}

locals {
  github_owner = split("/", var.github_repository)[0]
  github_name  = split("/", var.github_repository)[1]
}

resource "aws_iam_role" "deploy" {
  name                 = "myrentflow-github-deploy"
  max_session_duration = 3600 # one hour, then the login is useless

  # Only a run on the main branch of this one repository. Pull requests, other
  # branches and other repositories get nothing.
  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Action    = "sts:AssumeRoleWithWebIdentity"
      Principal = { Federated = aws_iam_openid_connect_provider.github.arn }
      Condition = {
        StringEquals = { "token.actions.githubusercontent.com:aud" = "sts.amazonaws.com" }
        StringLike = {
          "token.actions.githubusercontent.com:sub" = [
            "repo:${var.github_repository}:ref:refs/heads/main",
            # The same, in the form with ids that GitHub uses for newer repositories.
            "repo:${local.github_owner}@*/${local.github_name}@*:ref:refs/heads/main",
          ]
        }
      }
    }]
  })
}

# Only the code: update the two functions, create the indexes, upload the web
# app. Changing the AWS setup itself stays with a person and "terraform apply".
resource "aws_iam_role_policy" "deploy" {
  name = "put-new-code-online"
  role = aws_iam_role.deploy.id

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Effect = "Allow"
        Action = [
          "lambda:UpdateFunctionCode",
          "lambda:GetFunctionConfiguration", # to wait until the new code is ready
        ]
        Resource = [for f in aws_lambda_function.this : f.arn]
      },
      {
        Effect   = "Allow"
        Action   = "lambda:InvokeFunction" # for prepareDatabase
        Resource = aws_lambda_function.this["jobs"].arn
      },
      {
        Effect   = "Allow"
        Action   = "s3:PutObject"
        Resource = "${aws_s3_bucket.web.arn}/*"
      },
      {
        Effect   = "Allow"
        Action   = "s3:ListBucket" # "aws s3 cp" looks before it uploads
        Resource = aws_s3_bucket.web.arn
      },
    ]
  })
}
