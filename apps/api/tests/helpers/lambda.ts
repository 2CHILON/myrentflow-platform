import type { APIGatewayProxyEventV2, Context } from 'aws-lambda';

export const ORIGIN_SECRET = 'only-cloudfront-knows-this-secret-value';
export const context = { awsRequestId: 'test' } as Context;

interface Call {
  method?: string;
  path: string;
  body?: unknown;
  cookies?: string[];
  headers?: Record<string, string>;
}

/** A request as AWS hands it to the function behind a Lambda address. */
export function webEvent({ method = 'GET', path, body, cookies, headers }: Call) {
  return {
    version: '2.0',
    routeKey: '$default',
    rawPath: path,
    rawQueryString: '',
    headers: {
      'content-type': 'application/json',
      'x-origin-secret': ORIGIN_SECRET,
      'cloudfront-viewer-address': '203.0.113.7:46532',
      ...headers,
    },
    ...(cookies && { cookies }),
    requestContext: { http: { method, path, sourceIp: '130.176.0.1' } },
    ...(body !== undefined && { body: JSON.stringify(body) }),
    isBase64Encoded: false,
  } as unknown as APIGatewayProxyEventV2;
}
