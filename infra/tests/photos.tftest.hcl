# The rules for the photo bucket.

mock_provider "aws" {
  source = "./tests/mocks"
}
mock_provider "archive" {}

variables {
  alarm_email = "alarms@example.com"
}

run "the_photos_are_private" {
  assert {
    condition = alltrue([
      aws_s3_bucket_public_access_block.photos.block_public_acls,
      aws_s3_bucket_public_access_block.photos.block_public_policy,
      aws_s3_bucket_public_access_block.photos.ignore_public_acls,
      aws_s3_bucket_public_access_block.photos.restrict_public_buckets,
    ])
    error_message = "Photos show the inside of people's homes. They must never be public."
  }

  assert {
    condition     = one(aws_s3_bucket_cors_configuration.photos.cors_rule).allowed_origins == toset([local.app_url])
    error_message = "Only our own app may upload photos from a browser."
  }

  assert {
    condition     = aws_s3_bucket_versioning.photos.versioning_configuration[0].status == "Enabled"
    error_message = "We promise that a deleted photo can be brought back for 30 days."
  }
}
