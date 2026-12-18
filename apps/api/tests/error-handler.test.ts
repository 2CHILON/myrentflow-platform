import express from 'express';
import { pinoHttp } from 'pino-http';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { AppError } from '../src/errors/app-error.js';
import { logger } from '../src/lib/logger.js';
import { errorHandler } from '../src/middleware/error-handler.js';

/** A tiny app with routes that throw each kind of error. */
function appThatThrows() {
  const app = express();
  app.use(express.json());
  app.use(pinoHttp({ logger }));

  app.get('/forbidden', () => {
    throw AppError.forbidden();
  });
  app.post('/validate', (req) => {
    z.object({ email: z.email() }).parse(req.body);
  });
  app.get('/bug', () => {
    throw new Error('database password is hunter2');
  });
  app.get('/async-bug', async () => {
    await Promise.reject(new Error('async failure'));
  });
  app.post('/echo', (req, res) => {
    res.json(req.body);
  });

  app.use(errorHandler);
  return app;
}

describe('errorHandler', () => {
  it('turns an AppError into its status code and message', async () => {
    const res = await request(appThatThrows()).get('/forbidden');

    expect(res.status).toBe(403);
    expect(res.body.error).toEqual({
      code: 'FORBIDDEN',
      message: 'You do not have permission to do this',
    });
  });

  it('turns a validation error into 400 with details', async () => {
    const res = await request(appThatThrows()).post('/validate').send({ email: 'not-an-email' });

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('BAD_REQUEST');
    expect(res.body.error.details[0].path).toEqual(['email']);
  });

  it('hides the details of unexpected errors', async () => {
    const res = await request(appThatThrows()).get('/bug');

    expect(res.status).toBe(500);
    expect(res.body.error).toEqual({ code: 'INTERNAL_ERROR', message: 'Something went wrong' });
    expect(JSON.stringify(res.body)).not.toContain('hunter2');
  });

  it('catches errors thrown in async handlers (Express 5)', async () => {
    const res = await request(appThatThrows()).get('/async-bug');

    expect(res.status).toBe(500);
  });

  it('rejects malformed JSON with 400', async () => {
    const res = await request(appThatThrows())
      .post('/echo')
      .set('Content-Type', 'application/json')
      .send('{"broken":');

    expect(res.status).toBe(400);
    expect(res.body.error.message).toBe('Malformed JSON body');
  });
});
