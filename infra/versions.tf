# Which tools these files need, and which AWS account and Region they work in.

terraform {
  required_version = ">= 1.11"

  required_providers {
    # The plugin that knows how to talk to AWS.
    aws = {
      source  = "hashicorp/aws"
      version = "~> 6.0" # any 6.x; .terraform.lock.hcl holds the exact one
    }
    # Makes random passwords.
    random = {
      source  = "hashicorp/random"
      version = "~> 3.7"
    }
    # Makes the zip file that Lambda wants.
    archive = {
      source  = "hashicorp/archive"
      version = "~> 2.7"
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
