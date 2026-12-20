import cookieParser from 'cookie-parser';
import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import { pinoHttp } from 'pino-http';
import { env } from './config/env.js';
import { logger } from './lib/logger.js';
import { errorHandler, notFoundHandler } from './middleware/error-handler.js';
import { accountRouter } from './modules/account/account.routes.js';
import { authRouter } from './modules/auth/auth.routes.js';
import { balanceRouter, myBillsRouter } from './modules/billing/billing.routes.js';
import { calendarRouter } from './modules/calendar/calendar.routes.js';
import { invitationRouter, myInvitationRouter } from './modules/invitations/invitation.routes.js';
import { meterRouter, myMetersRouter } from './modules/meters/meter.routes.js';
import { staffRouter } from './modules/memberships/staff.routes.js';
import { moveOutRouter } from './modules/move-outs/move-out.routes.js';
import { notificationRouter } from './modules/notifications/notification.routes.js';
import { organizationRouter } from './modules/organizations/organization.routes.js';
import { paymentAccountRouter } from './modules/payments/payment-account.routes.js';
import { mpesaCallbackRouter, paymentRouter } from './modules/payments/payment.routes.js';
import { propertyRouter, unitRouter } from './modules/properties/property.routes.js';
import { repairRouter } from './modules/repairs/repair.routes.js';
import { reportRouter } from './modules/reports/report.routes.js';
import { statsRouter } from './modules/stats/stats.routes.js';
import { myHomeRouter, tenancyRouter } from './modules/tenancies/tenancy.routes.js';
import { meRouter } from './modules/users/me.routes.js';
import { healthRouter } from './routes/health.js';

/** M-Pesa confirmation addresses contain a secret, which must not reach the logs. */
export function hideCallbackSecret<T extends { url: string }>(req: T) {
  if (!req.url.startsWith('/callbacks/')) return req;
  return { ...req, url: '/callbacks/[REDACTED]', params: undefined };
}

/**
 * Builds the Express application without starting it. Keeping "build" separate from
 * "listen" (server.ts) lets tests call the app directly with supertest.
 *
 * Middleware runs top to bottom, so the order matters.
 */
export function createApp() {
  const app = express();

  app.disable('x-powered-by');
  app.set('trust proxy', 1); // behind one AWS load balancer: use its client IP

  app.use(helmet()); // secure HTTP headers
  app.use(cors({ origin: env.CORS_ORIGINS, credentials: true }));
  app.use(express.json({ limit: '100kb' }));
  app.use(cookieParser()); // fills req.cookies (refresh token)
  // One log line per request, adds req.log.
  app.use(pinoHttp({ logger, serializers: { req: hideCallbackSecret } }));

  app.use('/health', healthRouter);
  app.use('/auth', authRouter);
  app.use('/me/invitations', myInvitationRouter);
  app.use('/me/home', myHomeRouter);
  app.use('/me/bills', myBillsRouter);
  app.use('/me/meters', myMetersRouter);
  app.use('/me/notifications', notificationRouter);
  app.use('/me/calendar', calendarRouter);
  app.use('/me/account', accountRouter);
  app.use('/me', meRouter);
  app.use('/organizations', organizationRouter);
  app.use('/properties', propertyRouter);
  app.use('/units', unitRouter);
  app.use('/invitations', invitationRouter);
  app.use('/staff', staffRouter);
  app.use('/tenancies', tenancyRouter);
  app.use('/stats', statsRouter);
  app.use('/balances', balanceRouter);
  app.use('/payments', paymentRouter);
  app.use('/payment-accounts', paymentAccountRouter);
  app.use('/meters', meterRouter);
  app.use('/repairs', repairRouter);
  app.use('/move-outs', moveOutRouter);
  app.use('/reports', reportRouter);
  app.use('/callbacks/mpesa', mpesaCallbackRouter);

  // Further feature routers (notifications, ...) are mounted here.

  app.use(notFoundHandler);
  app.use(errorHandler); // must be last
  return app;
}
