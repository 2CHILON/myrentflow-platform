# Postmortems

A postmortem is a short report after something went wrong: what happened, why, and what changes so that it cannot happen the same way again.

**Blameless:** it asks why the system let the mistake through, not who made it. People who are not afraid of blame report problems early.

## When to write one

- Users could not use the app, or part of it, for more than a few minutes
- Money or data was wrong, lost or seen by the wrong person
- A deploy or a job failed in a way that the checks should have caught
- Anything that surprised you, even without harm

Write it within a few days, while everyone remembers.

## How

Copy [the template](template.md) to `YYYY-MM-DD-short-name.md`, fill it in, and open a pull request like any other change. Track the action items until they are done.

| Date | Incident | Impact |
| --- | --- | --- |
| 2026-12-21 | [The first automatic deploy stopped halfway](2026-12-21-first-automatic-deploy.md) | none |
