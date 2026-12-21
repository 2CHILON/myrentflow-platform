import { PutObjectCommand, S3Client, S3ServiceException } from '@aws-sdk/client-s3';
import mongoose from 'mongoose';
import { env } from '../config/env.js';
import { makeBackup } from '../db/backup-file.js';

const ALREADY_EXISTS = 412;

/**
 * Stores a copy of the whole database in the backup bucket, which deletes it
 * after 30 days. What is in the copy: db/backup-file.ts.
 */
export async function backUpDatabase(
  bucket = env.BACKUP_BUCKET,
  client: Pick<S3Client, 'send'> = new S3Client({}),
) {
  if (!bucket) throw new Error('BACKUP_BUCKET is not set');

  // Such as "2026-12-20T23-00Z.jsonl.gz": the names sort by time.
  const name = `${new Date().toISOString().slice(0, 16).replace(':', '-')}Z.jsonl.gz`;
  const { connection } = mongoose;
  const { file, counts } = await makeBackup(connection.getClient(), connection.db!);
  try {
    await client.send(
      new PutObjectCommand({
        Bucket: bucket,
        Key: name,
        Body: file,
        ContentType: 'application/gzip',
        IfNoneMatch: '*', // never replace a copy; the bucket insists on this
      }),
    );
  } catch (error) {
    // Two runs in the same minute: the first one has already stored the copy.
    const exists =
      error instanceof S3ServiceException && error.$metadata.httpStatusCode === ALREADY_EXISTS;
    if (!exists) throw error;
  }
  return {
    documents: Object.values(counts).reduce((sum, count) => sum + count, 0),
    bytes: file.length,
  };
}
