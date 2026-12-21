/**
 * npm run backup:restore                                   the newest copy
 * npm run backup:restore -- 2026-12-20T23-00Z.jsonl.gz     a certain copy
 *
 * Without RESTORE_URI it is a practice: the copy goes into a throw-away database
 * on this computer and is deleted again. With RESTORE_URI in apps/api/.env it
 * goes into that database, which must be empty. Guide: docs/deployment/backups.md
 *
 * Needs "aws login --profile myrentflow". The copy is never saved as a file here.
 */
import { execFileSync, spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import { restoreBackup } from '../src/db/backup-file.js';

const infra = fileURLToPath(new URL('../../../infra', import.meta.url));
const login = ['--profile', process.env.AWS_PROFILE ?? 'myrentflow'];
const ask = (program: string, ...args: string[]) =>
  execFileSync(program, args, { cwd: infra, encoding: 'utf8' }).trim();

const bucket = ask('terraform', 'output', '-raw', 'backup_bucket');
const newest = () =>
  ask(
    'aws',
    ...['s3api', 'list-objects-v2', '--bucket', bucket, '--output', 'text'],
    ...['--query', 'sort_by(Contents || `[]`, &Key)[-1].Key', ...login],
  );
const name = process.argv[2] ?? newest();
if (name === 'None') {
  console.error('There is no copy yet. Make one first: docs/deployment/backups.md');
  process.exit(1);
}

const practice = process.env.RESTORE_URI ? undefined : await MongoMemoryServer.create();
const uri = process.env.RESTORE_URI || practice!.getUri('practice');
try {
  const { connection } = await mongoose.connect(uri);
  console.log(`Restoring ${name} into ${practice ? 'a throw-away database' : connection.name}`);

  const download = spawn('aws', ['s3', 'cp', `s3://${bucket}/${name}`, '-', ...login], {
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  console.table(await restoreBackup(download.stdout, connection.db!));
  console.log(
    practice
      ? 'The copy is complete and can be restored. The throw-away database is deleted now.'
      : 'Restored. Next: create the indexes, see docs/deployment/backups.md',
  );
} catch (error) {
  console.error(`Not restored: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
  await practice?.stop();
}
