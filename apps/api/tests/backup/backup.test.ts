import { Readable } from 'node:stream';
import { gunzipSync, gzipSync } from 'node:zlib';
import { S3ServiceException, type S3Client } from '@aws-sdk/client-s3';
import mongoose from 'mongoose';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { makeBackup, restoreBackup } from '../../src/db/backup-file.js';
import { backUpDatabase } from '../../src/jobs/backup.js';
import { useTestDatabase } from '../helpers/db.js';

useTestDatabase();

const { Binary, Double, Long, ObjectId } = mongoose.mongo;
const source = () => mongoose.connection.db!;
const target = () => mongoose.connection.getClient().db(`${source().databaseName}-restored`);
const backup = () => makeBackup(mongoose.connection.getClient(), source());
const restore = (file: Buffer) => restoreBackup(Readable.from([file]), target());

afterEach(() => target().dropDatabase());

/** Two collections, and more documents than are saved at once. */
async function fillDatabase() {
  await source()
    .collection('users')
    .insertOne({
      _id: new ObjectId(),
      name: 'Wanjirũ "Mary"\nKamau',
      createdAt: new Date('2026-12-20T10:00:00Z'),
      key: new Binary(Buffer.from([0, 255, 10])),
      share: new Double(5),
      large: Long.fromString('9007199254740993'),
      nothing: null,
      list: [{ amount: 12_000 }],
    });
  await source()
    .collection<{ _id: number }>('bills')
    .insertMany(Array.from({ length: 1203 }, (_, _id) => ({ _id, amount: _id * 10 })));
}

describe('a copy of the database', () => {
  it('brings back every document, with the same types', async () => {
    await fillDatabase();
    const { file, counts } = await backup();
    expect(counts).toMatchObject({ users: 1, bills: 1203 });
    expect(await restore(file)).toEqual({ users: 1, bills: 1203 });

    for (const name of ['users', 'bills']) {
      const read = (db: ReturnType<typeof source>) =>
        db.collection(name).find({}, { promoteValues: false }).sort({ _id: 1 }).toArray();
      expect(await read(target())).toEqual(await read(source()));
    }
  });

  it('is never restored over existing data', async () => {
    const { file } = await backup();
    await target().collection('users').insertOne({ name: 'Already here' });
    await expect(restore(file)).rejects.toThrow('is not empty');
    expect(await target().collection('users').countDocuments()).toBe(1);
  });

  it('is refused when something is missing', async () => {
    await fillDatabase();
    const { file } = await backup();
    const lines = gunzipSync(file).toString().split('\n');

    await expect(restore(file.subarray(0, file.length / 2))).rejects.toThrow();
    await target().dropDatabase();
    await expect(restore(gzipSync(lines.slice(0, 5).join('\n')))).rejects.toThrow('incomplete');
    await target().dropDatabase();
    await expect(restore(gzipSync(lines.slice(1).join('\n')))).rejects.toThrow('incomplete');
  });
});

describe('the nightly backup', () => {
  const bucket = (send = vi.fn().mockResolvedValue({})) => ({
    send,
    client: { send } as unknown as Pick<S3Client, 'send'>,
  });
  const answer = (httpStatusCode: number) =>
    new S3ServiceException({
      name: 'Refused',
      message: 'Refused',
      $fault: 'client',
      $metadata: { httpStatusCode },
    });

  it('stores the copy under its time, without replacing another', async () => {
    await fillDatabase();
    const { send, client } = bucket();
    expect(await backUpDatabase('copies', client)).toMatchObject({ documents: 1204 });

    const { input } = send.mock.calls[0]![0] as { input: { Key: string; Body: Buffer } };
    expect(input).toMatchObject({ Bucket: 'copies', IfNoneMatch: '*' });
    expect(input.Key).toMatch(/^\d{4}-\d\d-\d\dT\d\d-\d\dZ\.jsonl\.gz$/);
    expect(await restore(input.Body)).toEqual({ users: 1, bills: 1203 });
  });

  it('accepts that another run stored the copy first', async () => {
    const { client } = bucket(vi.fn().mockRejectedValue(answer(412)));
    await expect(backUpDatabase('copies', client)).resolves.toBeDefined();
  });

  it('fails loudly otherwise, so that the alarm goes off', async () => {
    const { client } = bucket(vi.fn().mockRejectedValue(answer(403)));
    await expect(backUpDatabase('copies', client)).rejects.toThrow('Refused');
    await expect(backUpDatabase(undefined, client)).rejects.toThrow('BACKUP_BUCKET');
  });
});
