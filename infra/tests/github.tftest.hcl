# The rules for GitHub's login to AWS.

mock_provider "aws" {
  source = "./tests/mocks"
}
mock_provider "archive" {}

variables {
  alarm_email = "alarms@example.com"
}

run "only_main_of_our_repository_may_log_in" {
  assert {
    condition = alltrue([
      for sub in jsondecode(aws_iam_role.deploy.assume_role_policy).Statement[0].Condition.StringLike["token.actions.githubusercontent.com:sub"] :
      endswith(sub, ":ref:refs/heads/main")
    ])
    error_message = "Pull requests could change the app if any branch may log in."
  }

  assert {
    condition = length(setsubtract(
      flatten([for s in jsondecode(aws_iam_role_policy.deploy.policy).Statement : s.Action]),
      ["lambda:UpdateFunctionCode", "lambda:GetFunctionConfiguration", "lambda:InvokeFunction", "s3:PutObject", "s3:ListBucket"],
    )) == 0
    error_message = "GitHub may only put new code online, not change the AWS setup."
  }
}

