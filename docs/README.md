# MyRentFlow documentation

This folder is the single source of truth for how MyRentFlow works and why it was built this way. The root [README](../README.md) gives the short version and links here.

| Section | Contents | Status |
| --- | --- | --- |
| `product/` | [Requirements per role](product/requirements.md) | Done |
| `architecture/` | [Overview](architecture/overview.md), [web app](architecture/web-app.md), [multi-tenancy](architecture/multi-tenancy.md), [data model](architecture/data-model.md), [RBAC matrix](architecture/rbac-matrix.md) | Done |
| `architecture/adr/` | Architecture Decision Records | Ongoing |
| `api/` | Endpoint reference: [auth](api/auth.md), [own account](api/account.md), [properties](api/properties.md), [invitations and tenancies](api/invitations.md), [staff](api/staff.md), [stats](api/stats.md), [billing](api/billing.md), [payments](api/payments.md), [payment accounts](api/payment-accounts.md), [meters](api/meters.md), [repairs](api/repairs.md), [moving out](api/move-outs.md), [notifications](api/notifications.md), [calendar](api/calendar.md), [reports](api/reports.md) | Started |
| `guides/` | [Local setup](guides/local-setup.md); contributing and testing to follow | Started |
| `deployment/` | [Terraform](deployment/terraform.md), [the API on Lambda](deployment/lambda.md), [CloudFront](deployment/cloudfront.md), [alarms](deployment/alarms.md), [backups](deployment/backups.md), [photos](deployment/photos.md), [automatic updates](deployment/github.md); cost budget to follow | Started |
| `operations/` | [Monitoring: speed, problems and alarms](operations/monitoring.md), [postmortems](operations/postmortems/README.md) | Started |
| `assets/` | Screenshots used in the root README, taken from the demo | Done |

Diagrams are written in [Mermaid](https://mermaid.js.org/), a text format that GitHub renders as images, so they live in git and are reviewed like code.

## Architecture Decision Records

An ADR is a short note that records one significant decision: the context, the options, what was chosen and the consequences. ADRs are numbered and never rewritten; a later ADR can supersede an earlier one. Copy [the template](architecture/adr/0000-adr-template.md) to add one.

| # | Decision | Status |
| --- | --- | --- |
| [0001](architecture/adr/0001-use-a-monorepo.md) | Use a monorepo with npm workspaces | Accepted |
| [0002](architecture/adr/0002-use-express-for-the-api.md) | Use Express for the API | Accepted |
| [0003](architecture/adr/0003-shared-database-with-scoped-access.md) | Shared database with server-enforced scoped access | Accepted |
| [0004](architecture/adr/0004-api-libraries-and-tooling.md) | API libraries and tooling (Mongoose, Zod, Pino, Vitest) | Accepted |
| [0005](architecture/adr/0005-session-tokens.md) | Short-lived access tokens with rotating refresh tokens | Accepted |
| [0006](architecture/adr/0006-encrypted-payment-keys.md) | Encrypt landlords' payment keys with a key outside the database | Accepted |
| [0007](architecture/adr/0007-web-app-libraries.md) | Web app libraries (React Router, TanStack Query) | Accepted |
| [0008](architecture/adr/0008-send-email-through-gmail.md) | Send email through Gmail until there is a domain | Accepted |
| [0009](architecture/adr/0009-run-the-api-on-lambda.md) | Run the API on AWS Lambda behind CloudFront | Accepted |
| [0010](architecture/adr/0010-describe-aws-with-terraform.md) | Describe the AWS services with Terraform | Accepted |
