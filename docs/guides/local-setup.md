# Local setup

How to run MyRentFlow on your own machine.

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

Login codes and other emails are printed in this console until email sending is connected.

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
| `npm test` | Run all tests |
| `npm run mpesa:try -- 0712345678` | Send a test M-Pesa prompt through the sandbox |
| `npm run lint` | Check code for common mistakes (ESLint) |
| `npm run format` | Format code (Prettier) |
| `npm run typecheck` | Check TypeScript types without building |
| `npm run build` | Compile everything for production |

The same checks run on GitHub for every pull request (see `.github/workflows/ci.yml`).

**On Windows**, the API test process sometimes crashes with `0xC0000409` before any test runs. `npm test` notices this one crash and starts again, up to 4 attempts. Failing tests are never retried. `npm run test:watch` does not restart by itself; run it again if it stops.
