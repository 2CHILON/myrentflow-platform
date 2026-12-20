# terraform test: checks the rules we never want to break. AWS is only pretended,
# so this needs no login and creates nothing.

mock_provider "aws" {
  source = "./tests/mocks"
}
mock_provider "archive" {}

variables {
  alarm_email = "alarms@example.com"
}

run "the_web_bucket_is_private" {
  assert {
    condition = alltrue([
      aws_s3_bucket_public_access_block.web.block_public_acls,
      aws_s3_bucket_public_access_block.web.block_public_policy,
      aws_s3_bucket_public_access_block.web.ignore_public_acls,
      aws_s3_bucket_public_access_block.web.restrict_public_buckets,
    ])
    error_message = "All four switches must stay on, or the bucket could become public."
  }

  assert {
    condition     = aws_s3_bucket_public_access_block.web.bucket == aws_s3_bucket.web.id
    error_message = "The switches must belong to the web bucket."
  }
}
