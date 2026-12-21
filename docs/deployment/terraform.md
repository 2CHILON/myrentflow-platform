# Creating the AWS services with Terraform

The files in [`infra/`](../../infra) say what should exist on AWS. Terraform compares them with what does exist and makes the difference. Why Terraform: [ADR-0010](../architecture/adr/0010-describe-aws-with-terraform.md).

| File | Contents |
| --- | --- |
| `versions.tf` | the tools, the Region, the login |
| `variables.tf` | values that can be changed without touching the rest |
| `backend.tf` | where the state is kept |
| `state.tf` | the private bucket for the state |
| `web-files.tf` | the private bucket for the built web app |
| `lambda.tf` | the two functions, their logs and the web address |
| `cloudfront.tf` | the public https address for the web app and the API |
| `viewer-request.js` | a small function that runs inside CloudFront |
| `github.tf` | the login for GitHub's automatic updates |
| `scheduler.tf` | when the jobs run |
| `photos.tf` | the private bucket for photos |
| `backups.tf` | the private bucket for the copies of the database |
| `alarms.tf` | the emails when something fails |
| `permissions.tf` | what the functions may do on AWS |
| `settings.tf` | the secrets in Parameter Store |
| `outputs.tf` | what Terraform shows at the end |
| `tests/` | rules that must never break, checked without AWS |
| `.terraform.lock.hcl` | the exact plugin version, the same for everyone |

## Before the first time

1. Install [Terraform](https://developer.hashicorp.com/terraform/install) 1.11 or newer and the AWS CLI 2.32 or newer.
2. Sign in as an IAM user, not as root. Do not create access keys.

```bash
npm run build:lambda              # the code that Terraform uploads when it creates the functions
aws login --profile myrentflow
cd infra
terraform init
```

3. Copy `terraform.tfvars.example` to `terraform.tfvars` and write in who gets the [alarms](alarms.md). Git ignores the copy.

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

`terraform destroy` would delete everything that these files created. The buckets with the state, the photos and the backups have `prevent_destroy`, so Terraform refuses, and nothing is deleted.

## The state

The state is Terraform's memory: which real thing on AWS belongs to which lines here. It can contain secrets. It is kept in a private S3 bucket (`backend.tf`), never in git.

- **Old versions** are kept for 90 days. If the state is damaged, an earlier version can be put back in the S3 console with "Show versions".
- **A lock** stops two people from applying at the same moment. If a run was cut off and the lock stayed, Terraform shows its ID. Make sure nobody is applying, then run `terraform force-unlock <ID>`.
- **On a new computer**, `terraform init` is enough to find the state.

The bucket is described in `state.tf`, so its own description is in the state it keeps. To build everything in an empty AWS account: leave out `backend.tf`, apply, write the new bucket's name into `backend.tf`, and run `terraform init -migrate-state`.

## If something goes wrong

- **The login has expired:** it lasts at most 12 hours. Run `aws login --profile myrentflow` again.
- **"No valid credential sources found", although you are signed in:** add this to `.aws/config` in your home folder, then run `terraform plan -var aws_profile=myrentflow-terraform`.

  ```ini
  [profile myrentflow-terraform]
  credential_process = aws configure export-credentials --profile myrentflow --format process
  ```
