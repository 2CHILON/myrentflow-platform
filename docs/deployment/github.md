# Automatic updates from GitHub

After every merge into `main`, GitHub tests the code again and then puts it online: both Lambda functions, the indexes, and the web app. It takes about 3 minutes. The job is called **Put online**, in [`.github/workflows/ci.yml`](../../.github/workflows/ci.yml).

```mermaid
sequenceDiagram
  participant G as GitHub (main)
  participant S as AWS login service
  participant L as Lambda and S3
  G->>G: lint, types, tests, Terraform checks
  G->>G: a signed note: "main of 2CHILON/myrentflow-platform"
  G->>S: the note
  S-->>G: a login for one hour, for the deploy role only
  G->>L: npm run deploy:api (both functions, then prepareDatabase)
  G->>L: npm run deploy:web
```

## No keys on GitHub

GitHub signs a short note for every run, saying which repository and branch it is (this standard is called OpenID Connect). AWS checks the signature and lends the role `myrentflow-github-deploy` for at most an hour, but only to runs on `main` of this repository ([`infra/github.tf`](../../infra/github.tf)). Pull requests, other branches and copies of the project get nothing. There is no password or key that could leak.

## What GitHub may do

Only put new code online: update the code of the two functions, start `prepareDatabase`, and upload files to the web bucket. It cannot delete anything, read settings or secrets, touch the photos or backups, or change the AWS setup. Changes to the setup, such as a new bucket, are still made by a person with `terraform apply`.

Terraform therefore ignores the code of the functions after creating them (`ignore_changes` in `lambda.tf`). Otherwise an older copy on someone's computer would replace what GitHub put online.

## Setting it up once

1. Apply `infra/` once with `github.tf` in it.
2. In GitHub, under **Settings > Secrets and variables > Actions > Variables**, add three repository variables. They are not secret: they are names, not passwords.

   | Variable | Value |
   | --- | --- |
   | `AWS_DEPLOY_ROLE` | `terraform output -raw deploy_role` |
   | `WEB_BUCKET` | `terraform output -raw web_bucket` |
   | `APP_URL` | `terraform output -raw app_url` |

Without `AWS_DEPLOY_ROLE`, the job is skipped.

## By hand

The same commands work on your own computer after `aws login --profile myrentflow`:

```bash
npm run deploy:api
npm run deploy:web
```

## When an update goes wrong

- **The job is red:** open it on the **Actions** tab; the failing step says why. Nothing after a failing step runs, so the web app is never newer than the API.
- **The new version has a bug:** revert the pull request on GitHub and merge the revert. GitHub puts the version before it online.
- **"Not authorized to perform sts:AssumeRoleWithWebIdentity":** the run was not on `main`, or the repository was renamed. Change `github_repository` in `infra/github.tf` and apply.
