/**
 * npm run lambda:try
 *
 * Runs the packed API the way AWS Lambda does, with a throw-away database and
 * without AWS: it loads the packed files, hands over one request at a time and
 * shows how long each takes. It never reads .env and sends no email.
 */
import { randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { buffer } from 'node:stream/consumers';
import { gunzipSync } from 'node:zlib';
import { MongoMemoryReplSet } from 'mongodb-memory-server';

const secret = randomBytes(32).toString('hex');
const database = await MongoMemoryReplSet.create({ replSet: { count: 1 } });

// A pretend S3 that keeps the last upload in memory.
let upload = Buffer.alloc(0);
const s3 = createServer((request, response) => {
  void buffer(request).then((body) => {
    upload = body;
    response.end();
  });
});
await new Promise<void>((ready) => s3.listen(0, '127.0.0.1', ready));

Object.assign(process.env, {
  NODE_ENV: 'production',
  LOG_LEVEL: 'error',
  MONGODB_URI: database.getUri('myrentflow-lambda'),
  JWT_ACCESS_SECRET: randomBytes(48).toString('base64url'),
  API_BASE_PATH: '/api',
  ORIGIN_SECRET: secret,
  // Required in production, but nothing below sends an email.
  GMAIL_USER: 'nobody@example.invalid',
  GMAIL_APP_PASSWORD: 'abcdefghijklmnop',
  BACKUP_BUCKET: 'pretend-backups',
  AWS_ENDPOINT_URL_S3: `http://127.0.0.1:${(s3.address() as AddressInfo).port}`,
  AWS_REGION: 'eu-west-1',
  AWS_ACCESS_KEY_ID: 'pretend',
  AWS_SECRET_ACCESS_KEY: 'pretend',
});
delete process.env.SETTINGS_PATH;

let problems = 0;

async function show(what: string, expected: unknown, work: () => Promise<unknown>) {
  const start = performance.now();
  const result = await work();
  const ms = Math.round(performance.now() - start);
  const ok = result === expected;
  if (!ok) problems += 1;
  console.log(`${ok ? '✓' : '✗'} ${what.padEnd(58)} ${String(result).padEnd(5)} ${ms} ms`);
}

type Handler = (
  event: unknown,
  context: unknown,
) => Promise<{ statusCode: number; done: string[] }>;
const load = async (file: string) =>
  (
    (await import(new URL(`../dist/lambda/${file}.mjs`, import.meta.url).href)) as {
      handler: Handler;
    }
  ).handler;

let api: Handler;
async function request(method: string, path: string, body?: object, originSecret = secret) {
  const event = {
    version: '2.0',
    rawPath: path,
    rawQueryString: '',
    headers: {
      'content-type': 'application/json',
      'x-origin-secret': originSecret,
      'x-viewer-ip': '203.0.113.7',
    },
    requestContext: { http: { method, path, sourceIp: '130.176.0.1' } },
    body: body && JSON.stringify(body),
  };
  return (await api(event, {})).statusCode;
}
const guess = () =>
  request('POST', '/api/auth/login', { email: 'nobody@example.com', password: 'a wrong guess' });

try {
  console.log('\nThe function behind the web address');
  await show('Cold start: load, connect and answer the first request', 200, async () => {
    api = await load('api');
    return request('GET', '/api/health');
  });
  await show('Warm: the same request again', 200, () => request('GET', '/api/health'));
  await show('Someone who goes around CloudFront', 403, () =>
    request('GET', '/api/health', undefined, 'a guess'),
  );
  await show('A wrong password', 401, guess);
  await show('The 11th wrong password in a row', 429, async () => {
    for (let i = 0; i < 9; i += 1) await guess();
    return guess();
  });

  console.log('\nThe function that the scheduler calls');
  const jobs = await load('jobs');
  const run = async (...names: string[]) => (await jobs({ jobs: names }, {})).done.join();
  await show('After each new version: create the indexes', 'prepareDatabase', () =>
    run('prepareDatabase'),
  );
  await show('Every minute: payments and reminders', 'payments,calendar', () =>
    run('payments', 'calendar'),
  );
  await show('Every 6 hours: bills', 'billing', () => run('billing'));
  await show('Every night: a complete copy of the database', true, async () => {
    await run('backup');
    return gunzipSync(upload).toString().trimEnd().split('\n').at(-1)!.startsWith('{"end"');
  });
} finally {
  console.log(problems ? `\n${problems} went wrong` : '\nEverything works as it would on Lambda.');
  s3.close();
  await database.stop();
}
process.exit(problems ? 1 : 0); // connections stay open on purpose, as on Lambda
