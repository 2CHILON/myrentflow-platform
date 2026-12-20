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
