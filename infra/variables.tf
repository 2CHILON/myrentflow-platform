variable "region" {
  description = "Where everything lives. Ireland, next to the MongoDB Atlas database."
  type        = string
  default     = "eu-west-1"
}

variable "aws_profile" {
  description = "The name of the login on this computer: aws login --profile myrentflow"
  type        = string
  default     = "myrentflow"
}

# No default, because this repository is public: write it in terraform.tfvars,
# which git ignores.
variable "alarm_email" {
  description = "Who gets an email when something fails."
  type        = string

  validation {
    condition     = can(regex("^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$", var.alarm_email))
    error_message = "This must be an email address."
  }
}
