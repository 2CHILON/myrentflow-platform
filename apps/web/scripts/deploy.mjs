/**
 * npm run deploy:web
 *
 * Builds the web app for the internet and uploads it to the web bucket.
 * GitHub runs this after every merge into main, with WEB_BUCKET and APP_URL.
 * On your own computer it needs "aws login --profile myrentflow" and an applied
 * infra/ folder, where it finds both.
 */
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';

const root = fileURLToPath(new URL('..', import.meta.url));
const infra = fileURLToPath(new URL('../../../infra', import.meta.url));
// On GitHub the login comes from the workflow; here, from your own profile.
const login = process.env.CI ? [] : ['--profile', process.env.AWS_PROFILE ?? 'myrentflow'];

const output = (name) =>
  execFileSync('terraform', ['output', '-raw', name], { cwd: infra, encoding: 'utf8' }).trim();
const bucket = `s3://${process.env.WEB_BUCKET || output('web_bucket')}`;
const address = process.env.APP_URL || output('app_url');

// The API has the same address as the app, so "/api" is enough.
process.env.VITE_API_URL = '/api';
await build({ root });

function upload(from, to, cacheControl, ...options) {
  const args = ['s3', 'cp', from, to, '--recursive', '--cache-control', cacheControl, ...options];
  execFileSync('aws', [...args, ...login], { cwd: root, stdio: 'inherit' });
}

// These names change whenever the contents do, so browsers may keep them for a
// year. Old ones stay: someone may still have yesterday's version open.
upload('dist/assets', `${bucket}/assets`, 'public, max-age=31536000, immutable');

// Last, because index.html points to the files above. Browsers always ask for the newest.
upload('dist', bucket, 'no-cache', '--exclude', 'assets/*');

console.log(`\nOnline: ${address}`);
