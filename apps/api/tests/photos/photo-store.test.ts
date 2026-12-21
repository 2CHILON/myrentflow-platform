import { S3Client, S3ServiceException } from '@aws-sdk/client-s3';
import { PHOTO_MAX_BYTES } from '@myrentflow/shared';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { env } from '../../src/config/env.js';
import { photoStore } from '../../src/lib/photo-store.js';

beforeAll(() => {
  env.PHOTO_BUCKET = 'test-photos';
  // Made-up keys: signing happens on this computer and sends nothing.
  Object.assign(process.env, {
    AWS_REGION: 'eu-west-1',
    AWS_ACCESS_KEY_ID: 'AKIAEXAMPLE',
    AWS_SECRET_ACCESS_KEY: 'example',
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('the photo bucket', () => {
  it('allows one JPEG of at most 2 MB, into incoming/', async () => {
    const { uploadId, url, fields } = await photoStore.uploadForm();
    expect(url).toContain('test-photos');
    expect(fields).toMatchObject({ key: `incoming/${uploadId}`, 'Content-Type': 'image/jpeg' });

    const policy = JSON.parse(Buffer.from(fields.Policy!, 'base64').toString()) as {
      conditions: unknown[];
    };
    expect(policy.conditions).toContainEqual(['content-length-range', 1, PHOTO_MAX_BYTES]);
    expect(policy.conditions).toContainEqual(['eq', '$Content-Type', 'image/jpeg']);
  });

  it('gives the same link for an hour, so browsers can keep the photo', async () => {
    vi.useFakeTimers({ now: new Date('2026-12-21T07:05:00Z') });
    const first = await photoStore.link('photos/a.jpg');
    vi.setSystemTime(new Date('2026-12-21T07:55:00Z'));
    expect(await photoStore.link('photos/a.jpg')).toBe(first);
    vi.setSystemTime(new Date('2026-12-21T08:01:00Z'));
    expect(await photoStore.link('photos/a.jpg')).not.toBe(first);
    expect(first).toContain('X-Amz-Expires=7200');
  });

  it('keeps an upload that arrived, and refuses one that did not', async () => {
    const send = vi.spyOn(S3Client.prototype, 'send').mockResolvedValue({} as never);
    const id = '7a1b4c3d-0000-4000-8000-000000000000';
    expect(await photoStore.keep(id, 'org1')).toBe(`photos/org1/${id}.jpg`);
    expect(send.mock.calls.map(([command]) => command.constructor.name)).toEqual([
      'HeadObjectCommand',
      'CopyObjectCommand',
      'DeleteObjectCommand',
    ]);

    const missing = new S3ServiceException({
      name: 'NotFound',
      $fault: 'client',
      $metadata: { httpStatusCode: 404 },
    });
    send.mockRejectedValueOnce(missing);
    await expect(photoStore.keep(id, 'org1')).rejects.toThrow('did not arrive');
  });
});
