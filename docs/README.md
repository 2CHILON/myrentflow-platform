# MyRentFlow documentation

This folder is the single source of truth for how MyRentFlow works and why it was built this way. The root [README](../README.md) is generated from it at the end of the project.

| Section | Contents | Status |
| --- | --- | --- |
| `product/` | Requirements per role, user stories | Planned (`architecture-docs` branch) |
| `architecture/` | System overview, multi-tenancy, data model, RBAC matrix | Planned (`architecture-docs` branch) |
| `architecture/adr/` | Architecture Decision Records | [Started](architecture/adr/) |
| `api/` | Endpoint reference (OpenAPI) | Planned (`api-foundation` branch onward) |
| `guides/` | Local setup, contributing, testing | Planned |
| `deployment/` | AWS setup, cost budget | Planned (`aws-infra` branch) |
| `assets/` | Diagrams and screenshots | Collected as we go |

## Architecture Decision Records

An ADR is a short note that records one significant decision: the context, the options, what was chosen and the consequences. ADRs are numbered and never rewritten; a later ADR can supersede an earlier one. Copy [the template](architecture/adr/0000-adr-template.md) to add one.

| # | Decision | Status |
| --- | --- | --- |
| [0001](architecture/adr/0001-use-a-monorepo.md) | Use a monorepo with npm workspaces | Accepted |
