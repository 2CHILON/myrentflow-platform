# Postmortem: the first automatic deploy stopped halfway

| | |
| --- | --- |
| **Date** | 2026-12-21 |
| **Duration** | 9 minutes, from the failed run to the successful one |
| **Impact** | none: no user saw an error. The API had the new code and the jobs the old code for 7 minutes; the change between them was not visible to users |
| **Status** | action items done |

## Summary

The first run of the new "Put online" job ([PR 36](https://github.com/2CHILON/myrentflow-platform/pull/36)) logged in to AWS and uploaded the new API code, then stopped: AWS refused the step that waits for the function to be ready. The wait used a command that needs a permission the deploy role does not have, on purpose. [PR 37](https://github.com/2CHILON/myrentflow-platform/pull/37) changed one word to a command that needs only an allowed permission, and the next run passed.

## Timeline

Nairobi time (EAT).

| Time | What happened |
| --- | --- |
| 08:13 | PR 36 merged; CI starts on `main` |
| 08:15 | Tests and Terraform checks pass; "Put online" starts, logs in to AWS, updates `myrentflow-api` |
| 08:15 | `aws lambda wait function-updated-v2` is refused: not allowed to `lambda:GetFunction`. The job stops; `myrentflow-jobs` and the web app are not updated |
| 08:17 | The failure is noticed on the Actions tab and the log is read |
| 08:18 | PR 37 opened: `function-updated` instead of `function-updated-v2` |
| 08:20 | PR 37 merged |
| 08:22 | "Put online" passes: both functions, the indexes and the web app are up to date |

## Root cause

- **Direct cause:** the two wait commands look alike but ask AWS different things. `function-updated-v2` calls `GetFunction`, which also hands out a download link for the code. `function-updated` calls `GetFunctionConfiguration`. The deploy role allows only the second, as least privilege requires.
- **Why the checks missed it:** the deploy command was tested against a pretend AWS that accepts every call. The Terraform tests checked which permissions the role has, but nothing compared them with the permissions that the commands need. The first test against the real AWS was the first deploy.

## What went well

- The pipeline stopped at the first failing step, so the web app was never newer than the API.
- The role's narrow permissions held: the mistake could not turn into a wider permission without a person changing Terraform.
- The log named the missing permission exactly, so the fix took one line and no change on AWS.
- The deploy runs again by itself with every merge, so the fix went online through the same path.

## What went badly

- Nobody was told by email: the AWS alarms watch the running app, not the deploy. It was noticed only because someone was watching the Actions tab.
- The first real test of the deploy happened on `main`.

## Action items

| Action | Owner | Status |
| --- | --- | --- |
| Use `function-updated`, which needs only an allowed permission ([PR 37](https://github.com/2CHILON/myrentflow-platform/pull/37)) | Claude | done |
| Write the permission each AWS call needs next to the call in `apps/api/scripts/deploy-api.mjs`, so a change to either is checked against the other | Claude | done |
| Turn on GitHub's email for failed workflow runs: on github.com, **Settings > Notifications > System > Actions**, "Only notify for failed workflows" | repository owner | to do |
