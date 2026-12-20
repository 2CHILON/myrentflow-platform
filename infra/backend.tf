# Where Terraform keeps its state: in the bucket that state.tf describes.
# Variables are not allowed here, because Terraform reads this before all else.

terraform {
  backend "s3" {
    bucket  = "myrentflow-state-274ff14d650a042bdbceb02666"
    key     = "production/terraform.tfstate"
    region  = "eu-west-1"
    profile = "myrentflow"
    encrypt = true

    # Puts a small lock file next to the state while someone is applying, so two
    # people cannot change AWS at the same moment.
    use_lockfile = true
  }
}
