# Shown after every apply: the values that only AWS knows.

output "web_bucket" {
  description = "The name of the bucket for the web app."
  value       = aws_s3_bucket.web.bucket
}

output "backup_bucket" {
  description = "The name of the bucket for the copies of the database."
  value       = aws_s3_bucket.backups.bucket
}

output "photo_bucket" {
  description = "The name of the bucket for photos."
  value       = aws_s3_bucket.photos.bucket
}

output "deploy_role" {
  description = "For GitHub: the role that puts new code online."
  value       = aws_iam_role.deploy.arn
}

output "state_bucket" {
  description = "The name of the bucket for Terraform's state."
  value       = aws_s3_bucket.state.bucket
}

output "api_url" {
  description = "The function's own address. It answers 403 to everyone except CloudFront."
  value       = aws_lambda_function_url.api.function_url
}

output "app_url" {
  description = "Where everyone opens MyRentFlow."
  value       = local.app_url
}

output "dashboard_url" {
  description = "The page of charts in CloudWatch: speed, requests and problems."
  value       = "https://${var.region}.console.aws.amazon.com/cloudwatch/home?region=${var.region}#dashboards/dashboard/${aws_cloudwatch_dashboard.app.dashboard_name}"
}
