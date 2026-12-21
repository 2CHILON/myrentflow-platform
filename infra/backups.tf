# The bucket for the nightly copies of the database. The free database has no
# backups of its own. How to restore one: docs/deployment/backups.md

resource "aws_s3_bucket" "backups" {
  bucket_prefix = "myrentflow-backups-"

  # Terraform refuses every plan that would delete this bucket.
  lifecycle {
    prevent_destroy = true
  }
}

resource "aws_s3_bucket_public_access_block" "backups" {
  bucket = aws_s3_bucket.backups.id

  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

# Also for privacy: the data of people who deleted their account leaves the copies.
resource "aws_s3_bucket_lifecycle_configuration" "backups" {
  bucket = aws_s3_bucket.backups.id

  rule {
    id     = "delete-after-30-days"
    status = "Enabled"
    filter {}

    expiration {
      days = 30
    }
  }
}

# Nobody can replace a copy, not even by mistake: every upload must say
# "only if this name does not exist yet".
resource "aws_s3_bucket_policy" "backups" {
  bucket     = aws_s3_bucket.backups.id
  depends_on = [aws_s3_bucket_public_access_block.backups]

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Sid       = "NeverReplaceACopy"
      Effect    = "Deny"
      Principal = "*"
      Action    = "s3:PutObject"
      Resource  = "${aws_s3_bucket.backups.arn}/*"
      Condition = { Null = { "s3:if-none-match" = "true" } }
    }]
  })
}

# The functions may add a copy. They may not read, list or delete one, so a
# mistake in our code or a stolen login to the app cannot reach the backups.
resource "aws_iam_role_policy" "backups" {
  name = "add-backups"
  role = aws_iam_role.lambda.id

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect   = "Allow"
      Action   = "s3:PutObject"
      Resource = "${aws_s3_bucket.backups.arn}/*"
    }]
  })
}
