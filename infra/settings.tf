# The API's secret settings, encrypted in Parameter Store.
#
# These are typed into the AWS console by hand, because only a person knows them:
#   MONGODB_URI, GMAIL_USER, GMAIL_APP_PASSWORD
# The ones below are random, so nobody has to invent or type them.

locals {
  settings_path = "/myrentflow/production"

  # Change a number to replace that secret at the next apply.
  # JWT_ACCESS_SECRET: everyone's access token stops working once.
  # PAYMENT_KEYS_SECRET: never change it, or every landlord must enter their M-Pesa keys again.
  generated = {
    JWT_ACCESS_SECRET   = 1
    PAYMENT_KEYS_SECRET = 1
  }
}

# "Ephemeral" means that Terraform forgets the value: it is not in the state.
ephemeral "random_password" "generated" {
  for_each = local.generated
  length   = each.key == "PAYMENT_KEYS_SECRET" ? 32 : 64
  special  = false
}

resource "aws_ssm_parameter" "generated" {
  for_each = local.generated

  name = "${local.settings_path}/${each.key}"
  type = "SecureString"

  # Only sent to AWS when the number above changes ("wo" is short for write-only).
  value_wo = (each.key == "PAYMENT_KEYS_SECRET"
    ? base64encode(ephemeral.random_password.generated[each.key].result) # 32 bytes in base64
    : ephemeral.random_password.generated[each.key].result
  )
  value_wo_version = each.value

  lifecycle {
    prevent_destroy = true
  }
}

# CloudFront must send this with every request, so Terraform has to remember it.
resource "random_password" "origin_secret" {
  length  = 48
  special = false
}

resource "aws_ssm_parameter" "origin_secret" {
  name  = "${local.settings_path}/ORIGIN_SECRET"
  type  = "SecureString"
  value = random_password.origin_secret.result
}
