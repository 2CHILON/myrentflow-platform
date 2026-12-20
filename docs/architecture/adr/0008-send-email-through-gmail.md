# ADR-0008: Send email through Gmail until there is a domain

- **Status:** Accepted
- **Date:** 2026-12-20

## Context

Every login needs an emailed code, so MyRentFlow cannot go online without sending real emails. There is no domain yet and no budget for one.

## Options considered

1. **Amazon SES**: about USD 0.10 to 0.16 per 1,000 emails and made for this. It has to be approved by Amazon before it may write to just anyone, and mail should come from a domain we own.
2. **A mail service with a free plan**, such as Brevo (300 emails a day): another account to manage, and it also wants a domain. Mail that claims to come from `gmail.com` but is sent by someone else is likely to be refused or marked as spam.
3. **Gmail with an app password**: free, needs no domain, and the mail really comes from Gmail. Limited to 500 emails a day.

## Decision

A Gmail account used only by MyRentFlow, through **Nodemailer**, the usual email library for Node.js. The rest of the API only knows the `Mailer` interface in `src/lib/mailer.ts`.

## Consequences

- Moving to Amazon SES later means one new class and other settings. Nothing that sends an email changes.
- 500 emails a day are shared by login codes, receipts and reminders. That suits testing and a few landlords. When the limit is reached, **nobody can log in with a code** until Google allows sending again, so we must move before that.
- Google may block an account that sends in unusual patterns. There is no support to call.
- The app password can be revoked on its own, without changing the password of the account. It lives in the settings of the server, never in git.
