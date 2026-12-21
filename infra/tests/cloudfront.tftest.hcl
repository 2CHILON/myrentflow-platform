# The rules for the public address.

mock_provider "aws" {
  source = "./tests/mocks"
}
mock_provider "archive" {}

variables {
  alarm_email = "alarms@example.com"
}

run "the_public_address_is_safe" {
  assert {
    condition     = aws_cloudfront_distribution.app.default_cache_behavior[0].viewer_protocol_policy == "redirect-to-https"
    error_message = "The web app must only be shown over https."
  }

  assert {
    condition     = aws_cloudfront_distribution.app.ordered_cache_behavior[0].viewer_protocol_policy == "https-only"
    error_message = "Passwords are sent to the API, so it must only accept https."
  }

  assert {
    condition     = aws_cloudfront_distribution.app.ordered_cache_behavior[0].cache_policy_id == data.aws_cloudfront_cache_policy.never.id
    error_message = "Answers of the API must never be kept, or one person could see another's bills."
  }

  assert {
    condition     = length(aws_cloudfront_distribution.app.custom_error_response) == 0
    error_message = "These also replace the API's own errors, so the app would not understand them."
  }

  assert {
    condition     = strcontains(aws_cloudfront_response_headers_policy.web.security_headers_config[0].content_security_policy[0].content_security_policy, "connect-src 'self' https://")
    error_message = "Without the photo bucket in connect-src, browsers refuse every upload."
  }

  assert {
    condition     = jsondecode(aws_s3_bucket_policy.web.policy).Statement[0].Condition.StringEquals["AWS:SourceArn"] == aws_cloudfront_distribution.app.arn
    error_message = "Only our own CloudFront address may read the web bucket."
  }
}
