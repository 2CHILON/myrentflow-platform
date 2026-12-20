// node --test "infra/tests/*.test.mjs": runs the CloudFront function without CloudFront.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';

const code = readFileSync(new URL('../viewer-request.js', import.meta.url), 'utf8');
const handler = runInNewContext(`${code}; handler`);
const visit = (uri, headers = {}) =>
  handler({ viewer: { ip: '203.0.113.7' }, request: { uri, headers } });

test('pages of the web app get the app itself', () => {
  for (const page of ['/', '/bills', '/properties/65f1/units', '/apis']) {
    assert.equal(visit(page).uri, '/index.html');
  }
});

test('files and the API keep their address', () => {
  for (const uri of ['/icon.svg', '/assets/index-B5p.js', '/api/health', '/api/me/bills']) {
    assert.equal(visit(uri).uri, uri);
  }
});

test('the API learns the real address of the visitor, not an invented one', () => {
  const { headers } = visit('/api/auth/login', { 'x-viewer-ip': { value: '1.2.3.4' } });
  assert.equal(headers['x-viewer-ip'].value, '203.0.113.7');
});
