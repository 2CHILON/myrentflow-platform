# The bucket for photos of properties and repairs. Browsers upload straight into
# it and load photos from it, with links that the API signs. Nothing in it is
# public. How it works: docs/deployment/photos.md

locals {
  photo_host = "https://${aws_s3_bucket.photos.bucket_regional_domain_name}"
}

resource "aws_s3_bucket" "photos" {
  bucket_prefix = "myrentflow-photos-"

  # Terraform refuses every plan that would delete this bucket.
  lifecycle {
    prevent_destroy = true
  }
}

resource "aws_s3_bucket_public_access_block" "photos" {
  bucket = aws_s3_bucket.photos.id

  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

# A deleted photo is kept for 30 days as an old version, in case it was a mistake.
resource "aws_s3_bucket_versioning" "photos" {
  bucket = aws_s3_bucket.photos.id

  versioning_configuration {
    status = "Enabled"
  }
}

resource "aws_s3_bucket_lifecycle_configuration" "photos" {
  bucket     = aws_s3_bucket.photos.id
  depends_on = [aws_s3_bucket_versioning.photos]

  # Uploads that the API never accepted, for example because the page was closed.
  rule {
    id     = "forget-unaccepted-uploads"
    status = "Enabled"
    filter {
      prefix = "incoming/"
    }
    expiration {
      days = 1
    }
  }

  rule {
    id     = "delete-old-versions"
    status = "Enabled"
    filter {}
    noncurrent_version_expiration {
      noncurrent_days = 30
    }
    expiration {
      expired_object_delete_marker = true # the marker of a photo that is gone for good
    }
  }
}

# Browsers may only upload from our own address.
resource "aws_s3_bucket_cors_configuration" "photos" {
  bucket = aws_s3_bucket.photos.id

  cors_rule {
    allowed_methods = ["POST"]
    allowed_origins = [local.app_url]
    allowed_headers = ["*"]
    max_age_seconds = 3600
  }
}

# The functions may accept, show and delete photos. Listing is only allowed so
# that a missing upload answers "not found" instead of "forbidden".
resource "aws_iam_role_policy" "photos" {
  name = "photos"
  role = aws_iam_role.lambda.id

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Effect   = "Allow"
        Action   = ["s3:PutObject", "s3:GetObject", "s3:DeleteObject"]
        Resource = "${aws_s3_bucket.photos.arn}/*"
      },
      {
        Effect   = "Allow"
        Action   = "s3:ListBucket"
        Resource = aws_s3_bucket.photos.arn
      },
    ]
  })
}
