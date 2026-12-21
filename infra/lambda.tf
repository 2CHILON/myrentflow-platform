# The API, as two Lambda functions made from the same packed code.
# How they work: docs/deployment/lambda.md

locals {
  functions = {
    # Answers web requests. More memory also means a faster processor, which
    # shortens the cold start and the password check.
    api = { memory = 1024, timeout = 30 }

    # Bills, payment checks and reminders. Nobody waits for it, so it may be slower.
    jobs = { memory = 512, timeout = 120 }
  }
}

# Run "npm run build:lambda" first: it makes the folder that is zipped here.
# Terraform uploads it only when it creates a function. New code after that comes
# from GitHub, or from "npm run deploy:api": see docs/deployment/github.md.
data "archive_file" "api" {
  type             = "zip"
  source_dir       = "${path.module}/../apps/api/dist/lambda"
  output_path      = "${path.module}/../apps/api/dist/lambda.zip"
  output_file_mode = "0644" # the same zip on Windows, macOS and Linux
}

resource "aws_lambda_function" "this" {
  for_each = local.functions

  function_name = "myrentflow-${each.key}"
  role          = aws_iam_role.lambda.arn
  handler       = "${each.key}.handler"
  runtime       = "nodejs24.x"
  architectures = ["x86_64"] # the password library is packed for this kind of processor
  memory_size   = each.value.memory
  timeout       = each.value.timeout

  filename         = data.archive_file.api.output_path
  source_code_hash = data.archive_file.api.output_base64sha256 # new code, new version

  environment {
    variables = {
      NODE_ENV      = "production"
      API_BASE_PATH = "/api"
      SETTINGS_PATH = local.settings_path # the passwords stay there, see settings.tf
      BACKUP_BUCKET = aws_s3_bucket.backups.bucket
      PHOTO_BUCKET  = aws_s3_bucket.photos.bucket
    }
  }

  # Otherwise Lambda would make a log group itself, one that keeps logs forever.
  depends_on = [aws_cloudwatch_log_group.lambda]

  # Otherwise an older copy of the code on someone's computer could replace the
  # newer one that GitHub put online.
  lifecycle {
    ignore_changes = [filename, source_code_hash]
  }
}

resource "aws_cloudwatch_log_group" "lambda" {
  for_each = local.functions

  name              = "/aws/lambda/myrentflow-${each.key}"
  retention_in_days = 30
}

# --- The web address, only for the function that answers web requests ---

resource "aws_lambda_function_url" "api" {
  function_name = aws_lambda_function.this["api"].function_name

  # Anyone can call the address, but our code refuses everyone who does not know
  # ORIGIN_SECRET. Only CloudFront will know it.
  authorization_type = "NONE"
}

# AWS wants both permissions for a public address. The second one is limited to
# calls through the address, so nobody can start the function in another way.
resource "aws_lambda_permission" "url" {
  statement_id           = "public-address"
  function_name          = aws_lambda_function.this["api"].function_name
  action                 = "lambda:InvokeFunctionUrl"
  principal              = "*"
  function_url_auth_type = "NONE"
}

resource "aws_lambda_permission" "invoke_through_url" {
  statement_id             = "public-address-invoke"
  function_name            = aws_lambda_function.this["api"].function_name
  action                   = "lambda:InvokeFunction"
  principal                = "*"
  invoked_via_function_url = true
}
