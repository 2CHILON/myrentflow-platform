# Which tools these files need, and which AWS account and Region they work in.

terraform {
  required_version = ">= 1.11"

  required_providers {
    # The plugin that knows how to talk to AWS.
    aws = {
      source  = "hashicorp/aws"
      version = "~> 6.0" # any 6.x; .terraform.lock.hcl holds the exact one
    }
  }
}

provider "aws" {
  region  = var.region
  profile = var.aws_profile

  # Written on everything we create, so the AWS bill can be split by project.
  default_tags {
    tags = {
      Project   = "myrentflow"
      ManagedBy = "terraform"
    }
  }
}
