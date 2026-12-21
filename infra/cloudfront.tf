# CloudFront: one https address for the web app and the API.
#
#   /api/*  -> the function "api"
#   the rest -> the files in the web bucket

locals {
  app_url = "https://${aws_cloudfront_distribution.app.domain_name}"
}

resource "aws_cloudfront_distribution" "app" {
  comment         = "MyRentFlow"
  enabled         = true
  is_ipv6_enabled = true
  http_version    = "http2and3"
  price_class     = "PriceClass_200" # includes the locations in Africa

  origin {
    origin_id                = "web"
    domain_name              = aws_s3_bucket.web.bucket_regional_domain_name
    origin_access_control_id = aws_cloudfront_origin_access_control.web.id
  }

  origin {
    origin_id   = "api"
    domain_name = "${aws_lambda_function_url.api.url_id}.lambda-url.${var.region}.on.aws"

    # Proves to our code that the request came through here.
    custom_header {
      name  = "x-origin-secret"
      value = random_password.origin_secret.result
    }

    custom_origin_config {
      http_port              = 80
      https_port             = 443
      origin_protocol_policy = "https-only"
      origin_ssl_protocols   = ["TLSv1.2"]
    }
  }

  # The web app: copies are kept close to the visitors.
  default_cache_behavior {
    target_origin_id           = "web"
    viewer_protocol_policy     = "redirect-to-https"
    allowed_methods            = ["GET", "HEAD"]
    cached_methods             = ["GET", "HEAD"]
    compress                   = true
    cache_policy_id            = data.aws_cloudfront_cache_policy.files.id
    response_headers_policy_id = aws_cloudfront_response_headers_policy.web.id

    function_association {
      event_type   = "viewer-request"
      function_arn = aws_cloudfront_function.viewer_request.arn
    }
  }

  # The API: never kept, because every answer belongs to one person.
  ordered_cache_behavior {
    path_pattern             = "/api/*"
    target_origin_id         = "api"
    viewer_protocol_policy   = "https-only"
    allowed_methods          = ["GET", "HEAD", "OPTIONS", "PUT", "POST", "PATCH", "DELETE"]
    cached_methods           = ["GET", "HEAD"]
    cache_policy_id          = data.aws_cloudfront_cache_policy.never.id
    origin_request_policy_id = data.aws_cloudfront_origin_request_policy.all_but_host.id

    function_association {
      event_type   = "viewer-request"
      function_arn = aws_cloudfront_function.viewer_request.arn
    }
  }

  restrictions {
    geo_restriction {
      restriction_type = "none"
    }
  }

  # The free *.cloudfront.net address comes with its own certificate.
  viewer_certificate {
    cloudfront_default_certificate = true
  }
}

resource "aws_cloudfront_function" "viewer_request" {
  name    = "myrentflow-viewer-request"
  runtime = "cloudfront-js-2.0"
  code    = file("${path.module}/viewer-request.js")
}

# --- Rules that AWS has ready for everyone ---

data "aws_cloudfront_cache_policy" "files" {
  name = "Managed-CachingOptimized"
}

data "aws_cloudfront_cache_policy" "never" {
  name = "Managed-CachingDisabled"
}

# Passes everything on except the address: Lambda only answers to its own.
data "aws_cloudfront_origin_request_policy" "all_but_host" {
  name = "Managed-AllViewerExceptHostHeader"
}

# --- What browsers may do with our pages ---

resource "aws_cloudfront_response_headers_policy" "web" {
  name = "myrentflow-web"

  security_headers_config {
    # Only our own scripts run, and the app only talks to our own API and the
    # photo bucket. So a script that someone smuggles into a page can neither
    # start nor send anything away.
    content_security_policy {
      content_security_policy = join("; ", [
        "default-src 'self'",
        "style-src 'self' 'unsafe-inline'",
        "img-src 'self' data: blob: ${local.photo_host}",
        "connect-src 'self' ${local.photo_host}",
        "object-src 'none'",
        "base-uri 'self'",
        "form-action 'self'",
        "frame-ancestors 'none'",
      ])
      override = true
    }
    strict_transport_security {
      access_control_max_age_sec = 31536000 # a year of https only
      override                   = true
    }
    content_type_options {
      override = true
    }
    frame_options {
      frame_option = "DENY" # nobody can show our pages inside theirs
      override     = true
    }
    referrer_policy {
      referrer_policy = "same-origin"
      override        = true
    }
  }
}

# --- Only this CloudFront address may read the web bucket ---

resource "aws_cloudfront_origin_access_control" "web" {
  name                              = "myrentflow-web"
  origin_access_control_origin_type = "s3"
  signing_behavior                  = "always"
  signing_protocol                  = "sigv4"
}

resource "aws_s3_bucket_policy" "web" {
  bucket = aws_s3_bucket.web.id

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Sid       = "OnlyOurCloudFront"
      Effect    = "Allow"
      Action    = "s3:GetObject"
      Resource  = "${aws_s3_bucket.web.arn}/*"
      Principal = { Service = "cloudfront.amazonaws.com" }
      Condition = { StringEquals = { "AWS:SourceArn" = aws_cloudfront_distribution.app.arn } }
    }]
  })
}

# --- The API has to know the address too. It is no secret, so it is not encrypted ---

resource "aws_ssm_parameter" "cors_origins" {
  name  = "${local.settings_path}/CORS_ORIGINS"
  type  = "String"
  value = local.app_url
}

resource "aws_ssm_parameter" "mpesa_callback" {
  name  = "${local.settings_path}/MPESA_CALLBACK_BASE_URL"
  type  = "String"
  value = "${local.app_url}/api"
}
