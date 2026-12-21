# MyRentFlow

**Rent, repairs and moving out, in one place for tenants, caretakers, landlords and property managers.**

[![CI](https://github.com/2CHILON/myrentflow-platform/actions/workflows/ci.yml/badge.svg)](https://github.com/2CHILON/myrentflow-platform/actions/workflows/ci.yml)
![Node.js 24](https://img.shields.io/badge/Node.js-24-339933?logo=nodedotjs&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178C6?logo=typescript&logoColor=white)
![React 19](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)
![MongoDB Atlas](https://img.shields.io/badge/MongoDB-Atlas-47A248?logo=mongodb&logoColor=white)
![AWS](https://img.shields.io/badge/AWS-Lambda%20%7C%20CloudFront%20%7C%20S3-FF9900?logo=amazonwebservices&logoColor=white)
![Terraform](https://img.shields.io/badge/Terraform-1.17-7B42BC?logo=terraform&logoColor=white)

**Live:** [myrentflow.github.io](https://myrentflow.github.io) &nbsp;·&nbsp; **Docs:** [docs/](docs/README.md) &nbsp;·&nbsp; **Try it locally in two commands:** [demo](#try-it-in-two-minutes)

MyRentFlow is a property management platform built for the Kenyan rental market. A tenant pays rent with an M-Pesa prompt on their phone and gets a numbered receipt. A caretaker sees which units are empty and which repairs are waiting. A landlord sees the money that came in, per property. And every one of them sees **only their own data**, enforced by the server and checked by automated tests.

<table>
  <tr>
    <td width="70%"><img src="docs/assets/manager-home.png" alt="The property manager's home: what is waiting for them, units filled and empty, and each property"></td>
    <td width="30%" rowspan="2"><img src="docs/assets/tenant-phone.png" alt="A tenant's home on a phone: what they owe, and buttons to pay rent, report a repair or move out"></td>
  </tr>
  <tr>
    <td><img src="docs/assets/property-building.png" alt="A property drawn in 3D, each unit coloured as filled, empty or moving out"></td>
  </tr>
</table>

<sub>Screenshots from the demo, with made-up people.</sub>

## Contents

- [Features](#features)
- [Try it in two minutes](#try-it-in-two-minutes)
- [Architecture](#architecture)
- [Security and data isolation](#security-and-data-isolation)
- [Tech stack](#tech-stack)
- [Repository layout](#repository-layout)
- [Development](#development)
- [Testing](#testing)
- [Deployment](#deployment)
- [Documentation](#documentation)
- [Roadmap](#roadmap)
- [Licence](#licence)

## Features

| | Tenant | Caretaker / agency | Landlord | Property manager |
| --- | :---: | :---: | :---: | :---: |
| Pay rent with an M-Pesa prompt, get a numbered receipt | ✓ | | | |
| Bills with rent, water and electricity from meter readings | ✓ | ✓ | ✓ | ✓ |
| Report a repair with photos, follow it to the end | ✓ | ✓ | ✓ | ✓ |
| Give notice, move out, get the deposit back | ✓ | ✓ | ✓ | ✓ |
| Property photos | sees | adds | adds | adds |
| Invite tenants and staff by email | | ✓ | ✓ | ✓ |
| Confirm payments made to a Till or Paybill | | ✓ | ✓ | ✓ |
| Occupancy, rent received and repair costs, printable reports | | ✓ | ✓ | ✓ |
| A 3D view of the building, units coloured by status | | ✓ | ✓ | ✓ |
| Connect a landlord's own M-Pesa (Daraja) keys | | | ✓ | ✓ |
| Many properties, landlords and staff in one organization | | | | ✓ |

Also for everyone: a calendar with email reminders, in-app and email notifications, sign-in with a code by email, and deleting your own account. The web app works on phones.

**Money never passes through MyRentFlow.** Rent goes straight from the tenant's M-Pesa to the landlord's Till or Paybill. Deposit refunds are paid by the landlord and only recorded here.

## Try it in two minutes

You need [Node.js 24](https://nodejs.org). No database, no AWS, no `.env` file.

```bash
git clone https://github.com/2CHILON/myrentflow-platform.git
cd myrentflow-platform
npm install
npm run demo:api      # terminal 1: the API with example people and homes
npm run dev:web       # terminal 2: the web app
```

Open <http://localhost:5173> and sign in as any person that terminal 1 lists. The demo database lives only in memory and disappears with `Ctrl+C`; its M-Pesa is pretend, so no phone rings and no money moves.

## Architecture

```mermaid
flowchart LR
  U[Phone or computer] -- https --> CF[CloudFront<br/>one address]
  CF -- "/" --> WEB[(S3<br/>the web app)]
  CF -- "/api" --> API[Lambda<br/>Express API]
  API --> DB[(MongoDB Atlas)]
  API -- signed links --> PH[(S3<br/>photos)]
  U -. uploads photos straight to .-> PH
  API --> MAIL[Gmail<br/>codes and notices]
  API <--> MP[Safaricom<br/>M-Pesa Daraja]
  EB[EventBridge Scheduler] --> JOBS[Lambda<br/>jobs] --> DB
  JOBS -- nightly backup --> BK[(S3<br/>backups)]
```

- **One API, all rules.** The React app holds no secrets and makes no access decisions; it shows what the API returns.
- **Serverless and cheap.** The API runs on AWS Lambda and costs nothing while nobody uses it. CloudFront serves the app and the API from one https address, so there are no cross-site cookies to worry about.
- **Scheduled jobs** make the monthly bills, finish move-outs, ask Safaricom about payments it never confirmed, send calendar reminders and back the database up every night, in Nairobi time.
- **Photos skip the API.** The browser shrinks a photo, removes its location data, and uploads it straight to a private bucket with a signed permission for that one file.
- **Everything on AWS is code.** Every bucket, function, alarm and permission is described with Terraform in [`infra/`](infra) and tested.

More in the [architecture overview](docs/architecture/overview.md) and the [decision records](docs/README.md#architecture-decision-records).

## Security and data isolation

- **Every query is scoped.** One shared database holds every organization; each request is limited on the server to the organization, properties, unit or tenancy the user may see ([multi-tenancy](docs/architecture/multi-tenancy.md)). Tests check that a neighbour, a former tenant or another organization gets nothing.
- **Role-based access control:** 30 permissions across four roles, kept in one [matrix](docs/architecture/rbac-matrix.md) shared by the API and the web app.
- **Sign-in:** bcrypt passwords, a 6-digit code by email, 15-minute access tokens and rotating refresh tokens in an `httpOnly` cookie, so a stolen refresh token is noticed ([ADR-0005](docs/architecture/adr/0005-session-tokens.md)).
- **Payments are confirmed only by the server**: by Safaricom's callback, by asking Safaricom, or by a staff member. Never by the browser.
- **Landlords' M-Pesa keys are encrypted** with a key that is kept outside the database ([ADR-0006](docs/architecture/adr/0006-encrypted-payment-keys.md)).
- **Secrets live in AWS Parameter Store**, never in git. GitHub deploys with a one-hour login from OpenID Connect, not stored keys, and may only update the code.
- **Strict security headers** (Content Security Policy, HSTS), and rate limits on sign-in and messages.

## Tech stack

| Layer | Tools |
| --- | --- |
| API | Node.js 24, TypeScript, Express 5, Mongoose, Zod, Pino |
| Web app | React 19, Vite, Tailwind CSS 4, React Router, TanStack Query, React Three Fiber |
| Data | MongoDB Atlas |
| Payments | Safaricom M-Pesa Daraja (STK Push), or a Till / Paybill confirmed by staff |
| Cloud | AWS Lambda, CloudFront, S3, EventBridge Scheduler, Parameter Store, CloudWatch, SNS |
| Infrastructure as code | Terraform, with tests |
| Quality | Vitest, Supertest, Testing Library, ESLint, Prettier, GitHub Actions |

## Repository layout

```text
apps/
  api/          Express API, also packed for AWS Lambda
  web/          React web app
packages/
  shared/       roles, permissions, limits and types used by both
infra/          Terraform: everything on AWS, with tests
docs/           product, architecture, API and deployment guides
.github/        CI and deploy workflow, issue and pull request templates
```

An npm workspaces monorepo ([ADR-0001](docs/architecture/adr/0001-use-a-monorepo.md)): one `npm install`, one pull request for a change that touches the API and the web app together.

## Development

To work with your own MongoDB database, real emails or the M-Pesa sandbox, follow the [local setup guide](docs/guides/local-setup.md). The commands you will use most:

| Command | What it does |
| --- | --- |
| `npm run dev:api` | Start the API, restarting on every save |
| `npm run dev:web` | Start the web app, updating on every save |
| `npm test` | Run every test |
| `npm run lint` / `npm run typecheck` | Check for mistakes and type errors |
| `npm run mpesa:try -- 0712345678` | Send a test M-Pesa prompt through the sandbox |

Work happens on short-lived branches with one pull request each ([GitHub Flow](https://docs.github.com/en/get-started/using-github/github-flow)), and commit messages follow [Conventional Commits](https://www.conventionalcommits.org).

## Testing

About 450 automated tests run on every pull request:

- **API:** every endpoint through Supertest, against a throw-away MongoDB, including the access rules for each role and the M-Pesa callbacks.
- **Web app:** pages through Testing Library, against a pretend API.
- **Infrastructure:** Terraform tests check, without AWS, that buckets stay private, that only `main` of this repository can deploy, and what each function may do.
- **Lambda:** CI packs the API and runs it the way Lambda does.

## Deployment

A merge into `main` puts the new version online by itself: GitHub runs every check again, then updates both Lambda functions and the web app, in about two minutes ([how](docs/deployment/github.md)). Changes to the AWS setup itself go through `terraform plan` and `terraform apply` by a person ([Terraform guide](docs/deployment/terraform.md)).

| Guide | |
| --- | --- |
| [The API on Lambda](docs/deployment/lambda.md) | functions, settings and secrets |
| [CloudFront](docs/deployment/cloudfront.md) | one address, security headers |
| [Alarms](docs/deployment/alarms.md) | emails when something breaks or goes quiet |
| [Backups](docs/deployment/backups.md) | nightly, kept 30 days, and how to restore |
| [Photos](docs/deployment/photos.md) | uploads, links and recovering a deleted photo |

## Documentation

Everything lives in [`docs/`](docs/README.md): [requirements per role](docs/product/requirements.md), [architecture](docs/architecture/overview.md), [data model](docs/architecture/data-model.md), the [API reference](docs/README.md) for every endpoint, and ten [architecture decision records](docs/README.md#architecture-decision-records) that explain why it is built this way.

## Roadmap

- An Android app in Kotlin, using the same API
- Bank transfers next to M-Pesa
- Amazon SES for email once there is a domain
- Uploaded 3D models of buildings, next to the generated ones

## Licence

Copyright © 2026 2CHILON. All rights reserved.

The code is public to read and review. It may not be copied, changed or used for another product without written permission.
