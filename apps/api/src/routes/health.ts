import { Router } from 'express';
import { dbStatus } from '../db/mongo.js';

/**
 * Health check used by the load balancer / hosting platform and by humans.
 * Returns 200 when the API can serve traffic, 503 when the database is unreachable.
 */
export const healthRouter = Router();

healthRouter.get('/', (_req, res) => {
  const database = dbStatus();
  const healthy = database === 'connected';

  res.status(healthy ? 200 : 503).json({
    status: healthy ? 'ok' : 'degraded',
    database,
    uptimeSeconds: Math.round(process.uptime()),
    timestamp: new Date().toISOString(),
  });
});
