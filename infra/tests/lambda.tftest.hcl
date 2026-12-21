# The rules for the two functions: what they may reach, and what can reach them.

mock_provider "aws" {
  source = "./tests/mocks"
}
mock_provider "archive" {}

variables {
  alarm_email = "alarms@example.com"
}

run "the_functions_run_safely" {
  assert {
    condition     = alltrue([for f in aws_lambda_function.this : f.environment[0].variables.NODE_ENV == "production"])
    error_message = "Outside production mode, login codes could end up in the logs."
  }

  assert {
    condition = alltrue([
      for f in aws_lambda_function.this : length(setsubtract(keys(f.environment[0].variables), ["NODE_ENV", "API_BASE_PATH", "SETTINGS_PATH", "BACKUP_BUCKET", "PHOTO_BUCKET"])) == 0
    ])
    error_message = "Secrets belong in Parameter Store: everyone who can open the Lambda console can read these."
  }

  assert {
    condition     = aws_lambda_function_url.api.function_name == "myrentflow-api"
    error_message = "Only the api function may have a web address."
  }

  assert {
    condition = alltrue([
      for resource in flatten([for s in jsondecode(aws_iam_role_policy.lambda.policy).Statement : s.Resource]) :
      can(regex(":parameter/myrentflow/|:log-group:/aws/lambda/myrentflow-", resource))
    ])
    error_message = "The functions may only reach their own settings and logs."
  }
}

run "the_secrets_are_encrypted" {
  assert {
    condition     = alltrue([for p in concat(values(aws_ssm_parameter.generated), [aws_ssm_parameter.origin_secret]) : p.type == "SecureString"])
    error_message = "Settings must be stored encrypted."
  }
}
