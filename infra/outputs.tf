# Shown after every apply: the values that only AWS knows.

output "web_bucket" {
  description = "The name of the bucket for the web app."
  value       = aws_s3_bucket.web.bucket
}

output "state_bucket" {
  description = "The name of the bucket for Terraform's state."
  value       = aws_s3_bucket.state.bucket
}
