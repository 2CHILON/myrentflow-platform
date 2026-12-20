# Creating the AWS services with Terraform

The files in [`infra/`](../../infra) say what should exist on AWS. Terraform compares them with what does exist and makes the difference. Why Terraform: [ADR-0010](../architecture/adr/0010-describe-aws-with-terraform.md).

| File | Contents |
| --- | --- |
| `versions.tf` | the tools, the Region, the login |
| `variables.tf` | values that can be changed without touching the rest |
| `web-files.tf` | the private bucket for the built web app |
| `outputs.tf` | what Terraform shows at the end |
| `tests/` | rules that must never break, checked without AWS |
| `.terraform.lock.hcl` | the exact plugin version, the same for everyone |

## Before the first time

1. Install [Terraform](https://developer.hashicorp.com/terraform/install) 1.11 or newer and the AWS CLI 2.32 or newer.
2. Sign in as an IAM user, not as root. Do not create access keys.

```bash
aws login --profile myrentflow
cd infra
terraform init
```

## Every change

```bash
terraform plan     # shows what would happen, changes nothing
terraform apply    # shows the same, then asks; only "yes" goes on
```

Read the last line of the plan before typing `yes`:

| Sign | Meaning |
| --- | --- |
| `+` | will be created |
| `~` | will be changed in place |
| `-` | will be deleted |
| `-/+` | will be deleted and created again: its contents are lost |

`terraform destroy` deletes everything that these files created.

## The state

`terraform.tfstate` is Terraform's memory: which real thing on AWS belongs to which lines here. Do not edit, delete or commit it.

## If something goes wrong

- **The login has expired:** it lasts at most 12 hours. Run `aws login --profile myrentflow` again.
- **"No valid credential sources found", although you are signed in:** add this to `.aws/config` in your home folder, then run `terraform plan -var aws_profile=myrentflow-terraform`.

  ```ini
  [profile myrentflow-terraform]
  credential_process = aws configure export-credentials --profile myrentflow --format process
  ```
