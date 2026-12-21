import { randomUUID } from 'node:crypto';
import {
  CopyObjectCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  S3Client,
  S3ServiceException,
} from '@aws-sdk/client-s3';
import { createPresignedPost } from '@aws-sdk/s3-presigned-post';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { PHOTO_MAX_BYTES } from '@myrentflow/shared';
import { env } from '../config/env.js';
import { AppError } from '../errors/app-error.js';

const HOUR = 3_600_000;
const TYPE = 'image/jpeg'; // the browser turns every photo into a JPEG

let client: S3Client | undefined;
const s3 = () => (client ??= new S3Client({}));

function bucket(): string {
  if (!env.PHOTO_BUCKET) throw new AppError(503, 'PHOTOS_OFF', 'Photos are not set up here');
  return env.PHOTO_BUCKET;
}

const notThere = (error: unknown) =>
  error instanceof S3ServiceException && error.$metadata.httpStatusCode === 404;

/**
 * Photos go from the browser straight to the private photo bucket, never through
 * the API. They land in `incoming/` first, which the bucket empties after a day;
 * only photos that the API accepts move on to `photos/`.
 */
export const photoStore = {
  /** Permission for ONE upload: 5 minutes, one JPEG, at most PHOTO_MAX_BYTES. */
  async uploadForm() {
    const uploadId = randomUUID();
    const { url, fields } = await createPresignedPost(s3(), {
      Bucket: bucket(),
      Key: `incoming/${uploadId}`,
      Conditions: [
        ['content-length-range', 1, PHOTO_MAX_BYTES],
        ['eq', '$Content-Type', TYPE],
      ],
      Fields: { 'Content-Type': TYPE },
      Expires: 300,
    });
    return { uploadId, url, fields };
  },

  /** Checks an upload and keeps it. Returns where it is kept. */
  async keep(uploadId: string, organizationId: string): Promise<string> {
    const Bucket = bucket();
    const from = `incoming/${uploadId}`;
    const arrived = await s3()
      .send(new HeadObjectCommand({ Bucket, Key: from }))
      .catch((error: unknown) => {
        if (notThere(error)) return null;
        throw error;
      });
    if (!arrived) throw AppError.badRequest('The photo did not arrive. Please try again.');

    const key = `photos/${organizationId}/${uploadId}.jpg`;
    await s3().send(new CopyObjectCommand({ Bucket, Key: key, CopySource: `${Bucket}/${from}` }));
    await s3().send(new DeleteObjectCommand({ Bucket, Key: from }));
    return key;
  },

  /**
   * A link that shows the photo for at least an hour. Within the same hour it is
   * the same link, so browsers can keep the photo instead of loading it again.
   */
  async link(key: string): Promise<string | null> {
    if (!env.PHOTO_BUCKET) return null;
    const hour = Math.floor(Date.now() / HOUR) * HOUR;
    const command = new GetObjectCommand({
      Bucket: env.PHOTO_BUCKET,
      Key: key,
      ResponseCacheControl: 'private, max-age=3600',
    });
    return getSignedUrl(s3(), command, { expiresIn: 7200, signingDate: new Date(hour) });
  },

  /** The bucket keeps a deleted photo for 30 days, in case it was a mistake. */
  async remove(key: string): Promise<void> {
    if (!env.PHOTO_BUCKET) return;
    await s3().send(new DeleteObjectCommand({ Bucket: env.PHOTO_BUCKET, Key: key }));
  },
};
