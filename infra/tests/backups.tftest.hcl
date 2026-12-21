# The rules for the copies of the database.

mock_provider "aws" {
  source = "./tests/mocks"
}
mock_provider "archive" {}

variables {
  alarm_email = "alarms@example.com"
}

run "the_backups_are_private_and_safe" {
  assert {
    condition = alltrue([
      aws_s3_bucket_public_access_block.backups.block_public_acls,
      aws_s3_bucket_public_access_block.backups.block_public_policy,
      aws_s3_bucket_public_access_block.backups.ignore_public_acls,
      aws_s3_bucket_public_access_block.backups.restrict_public_buckets,
    ])
    error_message = "The copies contain everyone's data. They must never become public."
  }

  assert {
    condition     = [for s in jsondecode(aws_iam_role_policy.backups.policy).Statement : s.Action] == ["s3:PutObject"]
    error_message = "The functions may add copies, but never read or delete them."
  }

  assert {
    condition     = aws_s3_bucket_lifecycle_configuration.backups.rule[0].expiration[0].days == 30
    error_message = "We promise that deleted accounts leave the copies after 30 days."
  }
}
