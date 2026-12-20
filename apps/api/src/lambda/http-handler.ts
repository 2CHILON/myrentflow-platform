import { createHash, timingSafeEqual } from 'node:crypto';
import type {
  APIGatewayProxyEventV2,
  APIGatewayProxyStructuredResultV2,
  Context,
} from 'aws-lambda';
import serverlessHttp from 'serverless-http';
import { createApp } from '../app.js';
import { env } from '../config/env.js';
import { logger } from '../lib/logger.js';
import { withConnections } from './invocation.js';

const sha256 = (value: string) => createHash('sha256').update(value).digest();

function answer(statusCode: number, code: string, message: string) {
  return {
    statusCode,
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ error: { code, message } }),
  };
}

/**
 * The address of the visitor. CloudFront stands in between, so the address that
 * Lambda sees is CloudFront's, and everyone would share one login limit.
 * CloudFront writes this header itself ("203.0.113.7:46532").
 */
function visitorIp(event: APIGatewayProxyEventV2): string {
  const viewer = event.headers['cloudfront-viewer-address'];
  return viewer?.replace(/:\d+$/, '') || event.requestContext.http.sourceIp;
}

/** The same request, as if the visitor had called us directly. */
function fromVisitor(event: APIGatewayProxyEventV2): APIGatewayProxyEventV2 {
  const ip = visitorIp(event);
  // Visitors can send a false x-forwarded-for, so it is replaced.
  const headers: APIGatewayProxyEventV2['headers'] = { ...event.headers, 'x-forwarded-for': ip };
  delete headers['x-origin-secret']; // not needed any more, so it cannot reach a log
  const { requestContext } = event;
  return {
    ...event,
    headers,
    requestContext: { ...requestContext, http: { ...requestContext.http, sourceIp: ip } },
  };
}

/** AWS wants cookies in a list of their own; serverless-http leaves a single one in the headers. */
function withCookies(response: APIGatewayProxyStructuredResultV2) {
  const { 'set-cookie': cookie, ...headers } = response.headers ?? {};
  return cookie ? { ...response, headers, cookies: [String(cookie)] } : response;
}

/**
 * Turns one request that AWS hands over into a call to the Express app, and the
 * answer back into what AWS expects. The app itself does not know the difference.
 *
 * The function has a public address of its own. Only CloudFront knows the
 * secret, so nobody can go around it and invent a visitor address.
 */
export function createHttpHandler() {
  const secret = env.ORIGIN_SECRET;
  if (!secret) throw new Error('ORIGIN_SECRET is required on Lambda');
  const expected = sha256(secret);
  const app = serverlessHttp(createApp(), { basePath: env.API_BASE_PATH });

  return async (
    event: APIGatewayProxyEventV2,
    context: Context,
  ): Promise<APIGatewayProxyStructuredResultV2> => {
    const given = event.headers['x-origin-secret'] ?? '';
    if (!timingSafeEqual(sha256(given), expected)) {
      return answer(403, 'FORBIDDEN', 'Use the address of the app');
    }
    const request = fromVisitor(event);
    try {
      return withCookies(await withConnections(() => app(request, context)));
    } catch (error) {
      logger.error({ err: error }, 'The request could not be handled');
      return answer(503, 'UNAVAILABLE', 'MyRentFlow is not available right now. Try again soon');
    }
  };
}
