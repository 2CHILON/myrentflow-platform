# Local setup

How to run MyRentFlow on your own machine.

## Just want to look around?

The demo needs no database and no `.env` file. From the repository root, after `npm install`, run these in **two terminals**:

```bash
npm run demo:api
```

```bash
npm run dev:web
```

Open <http://localhost:5173>. The first terminal lists the example people and their password. If you create your own account, its codes appear there too, instead of in an email.

The demo uses a throw-away database that only this computer can reach; `Ctrl+C` stops it and deletes everything. It never reads `.env`. Its M-Pesa is pretend: a request is "paid" after 6 seconds, no phone rings and no money moves. Both the demo and the real API use port 4000, so run one at a time. Login attempts are limited to 10 per 15 minutes; restarting the demo resets that.

The rest of this page is for working with your own database.

## Prerequisites

| Tool | Version | Check |
| --- | --- | --- |
| Node.js | 22.12 or newer (24 recommended) | `node --version` |
| npm | 10 or newer | `npm --version` |
| Git | any recent version | `git --version` |
| MongoDB | an Atlas free-tier cluster, or MongoDB running locally | |

## 1. Install dependencies

From the repository root:

```bash
npm install
```

npm workspaces install the dependencies of every app in `apps/` and `packages/` at once, into a single `node_modules` folder at the root.

## 2. Create a MongoDB database

1. Sign in to [MongoDB Atlas](https://www.mongodb.com/cloud/atlas) and create a free **M0** cluster.
2. Under **Database Access**, create a database user with a strong password.
3. Under **Network Access**, add your current IP address.
4. Click **Connect > Drivers** and copy the connection string.

## 3. Configure the API

```bash
cp apps/api/.env.example apps/api/.env
```

Open `apps/api/.env` and paste your connection string into `MONGODB_URI`, replacing `<user>`, `<password>` and `<cluster>`. The `.env` file is ignored by git, so your password never gets committed.

Then generate a secret for signing login tokens and paste it into `JWT_ACCESS_SECRET`:

```bash
node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"
```

Use a different secret in every environment (development, staging, production), and never share it.

The API validates its configuration at startup and stops with a clear message if anything is missing.

## 4. Run the API

```bash
npm run dev:api
```

The API restarts automatically when you save a file. Check it is running:

```bash
curl http://localhost:4000/health
```

`"status": "ok"` and `"database": "connected"` mean everything works.

Login codes and other emails are printed in this console, unless you [connect Gmail](#real-emails-through-gmail).

## 5. Run the web app

In a second terminal:

```bash
npm run dev:web
```

Open <http://localhost:5173>. It expects the API on `http://localhost:4000`; set `VITE_API_URL` in `apps/web/.env` for another address. Use `localhost` and not `127.0.0.1`, because the API only accepts the addresses in `CORS_ORIGINS`.

## Real emails through Gmail

Optional: without it, emails are printed in the API console. In production it is required, because login codes must not end up in the logs.

1. Create a Google account only for MyRentFlow and turn on **2-Step Verification**.
2. Create an app password on <https://myaccount.google.com/apppasswords>.
3. In `apps/api/.env`, fill in `GMAIL_USER` (the address) and `GMAIL_APP_PASSWORD` (the 16 letters). Never commit or share them.
4. Run `npm run email:try -- you@example.com` with your own address. `Invalid login` means the address or the app password is wrong.

From then on, `npm run dev:api` sends real emails to the addresses in your database, so only use addresses you own. `npm run demo:api` never sends any.

The design of all emails is in `apps/api/src/lib/email-page.ts`. Every email also has a plain version, for mail apps that show no design.

## M-Pesa sandbox

Optional: without it the API runs normally, with payments switched off. The sandbox uses test money only.

1. On the [Daraja portal](https://developer.safaricom.co.ke), create a sandbox app with **Lipa Na M-Pesa Sandbox** and **M-Pesa Sandbox** ticked.
2. In `apps/api/.env`, fill in `MPESA_SANDBOX_CONSUMER_KEY` and `MPESA_SANDBOX_CONSUMER_SECRET` from the app, and `MPESA_SANDBOX_PASSKEY` from the portal's M-Pesa Express test credentials. Never commit or share them.
3. Run `npm run mpesa:try -- 0712345678` with your own number. It needs no database and says whether the credentials work.

`MPESA_CALLBACK_BASE_URL` is the address Safaricom sends confirmations to. It cannot reach `localhost`, so leave the example value in place while developing: the API asks Safaricom for the result instead, which takes a minute or two.

To connect a Till or Paybill with its own keys (see [payment accounts](../api/payment-accounts.md)), also fill in `PAYMENT_KEYS_SECRET`. Generate it with the command shown in `.env.example`.

## Everyday commands

Run these from the repository root:

| Command | What it does |
| --- | --- |
| `npm run dev:api` | Start the API in watch mode |
| `npm run dev:web` | Start the web app; changes appear as you save |
| `npm run demo:api` | Start the API with example data instead of your database |
| `npm test` | Run all tests |
| `npm run mpesa:try -- 0712345678` | Send a test M-Pesa prompt through the sandbox |
| `npm run email:try -- you@example.com` | Send a test email through Gmail |
| `npm run build:lambda` | Pack the API for AWS Lambda |
| `npm run deploy:api` | Put the API online (GitHub does this after every merge) |
| `npm run deploy:web` | Build the web app and put it online (GitHub does this too) |
| `npm run backup:restore` | Try the newest backup in a throw-away database |
| `npm run lambda:try` | Pack the API and run it the way AWS Lambda does |
| `npm run lint` | Check code for common mistakes (ESLint) |
| `npm run format` | Format code (Prettier) |
| `npm run typecheck` | Check TypeScript types without building |
| `npm run build` | Compile everything for production |

The same checks run on GitHub for every pull request (see `.github/workflows/ci.yml`).

**On Windows**, the API test process sometimes crashes with `0xC0000409` before any test runs. `npm test` notices this one crash and starts again, up to 4 attempts. Failing tests are never retried. `npm run test:watch` does not restart by itself; run it again if it stops.
