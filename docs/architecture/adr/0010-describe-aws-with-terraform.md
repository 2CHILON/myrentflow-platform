# ADR-0010: Describe the AWS services with Terraform

- **Status:** Accepted
- **Date:** 2026-12-20

## Context

MyRentFlow needs about ten AWS services that depend on each other. Clicked together in the AWS console, nobody can see later what was set or why, and setting it up again would be guesswork.

## Options considered

1. **The AWS console**: easy to start with, but there is no history, no review and no way back.
2. **AWS CloudFormation or CDK**: made by AWS, and AWS keeps the state. They work with AWS only.
3. **Terraform**: short files, a clear plan before every change, and the same tool works with other providers. We have to look after the state ourselves.

## Decision

**Option 3**, in the folder `infra/`, in the Region Ireland (`eu-west-1`), next to the MongoDB Atlas database.

## Consequences

- Every change to AWS is a file in a pull request. GitHub checks the files but has no AWS login.
- A person reads the plan and applies it from their own computer, with a login that expires (`aws login`). There are no long-lived access keys.
- The state stays on one computer at first and is never committed, because it can contain secrets. It moves to a private S3 bucket before anything important depends on it.
- What Terraform made is changed with Terraform only. Changes made by hand in the console are undone by the next apply.
