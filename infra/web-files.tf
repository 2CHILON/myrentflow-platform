# The bucket for the built web app: HTML, JavaScript and images.
# Visitors will get these files from CloudFront, never from the bucket itself.

resource "aws_s3_bucket" "web" {
  # Bucket names are shared by all AWS customers, so AWS adds a unique ending.
  bucket_prefix = "myrentflow-web-"

  # The files can be built again at any time, so the bucket may be deleted while
  # it is full. Never copy this line to a bucket with photos or backups.
  force_destroy = true
}

# Four switches that together mean: nothing in here can become public, not even
# by a mistake in another setting.
resource "aws_s3_bucket_public_access_block" "web" {
  bucket = aws_s3_bucket.web.id

  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}
