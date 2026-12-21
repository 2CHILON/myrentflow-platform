import type { Readable } from 'node:stream';
import { buffer } from 'node:stream/consumers';
import { pipeline } from 'node:stream/promises';
import { createGunzip, createGzip } from 'node:zlib';
import mongoose, { type mongo } from 'mongoose';

/**
 * A copy of the whole database in one compressed text file, one document per line:
 *
 *   { "collection": "users", "document": { ... } }
 *   { "end": { "users": 12, "tenancies": 9 } }
 *
 * The last line counts what came before it, so a copy that was cut off is noticed.
 */
type Counts = Record<string, number>;
interface Line {
  collection?: string;
  document?: mongo.Document;
  end?: Counts;
}

const { EJSON } = mongoose.mongo.BSON;
// "Not relaxed" keeps every type: plain JSON would turn dates and ids into text.
const toLine = (line: Line) => `${EJSON.stringify(line, { relaxed: false })}\n`;

async function collectionNames(db: mongo.Db): Promise<string[]> {
  const all = await db.listCollections({ type: 'collection' }, { nameOnly: true }).toArray();
  return all.map(({ name }) => name).filter((name) => !name.startsWith('system.'));
}

/** Reads everything as it was at one moment, even while people keep using the app. */
async function* readDatabase(client: mongo.MongoClient, db: mongo.Db, counts: Counts) {
  const names = await collectionNames(db);
  const session = client.startSession({ snapshot: true });
  try {
    for (const collection of names) {
      counts[collection] = 0;
      const documents = db.collection(collection).find({}, { session, promoteValues: false });
      for await (const document of documents) {
        counts[collection] += 1;
        yield toLine({ collection, document });
      }
    }
    yield toLine({ end: counts });
  } finally {
    await session.endSession();
  }
}

export async function makeBackup(client: mongo.MongoClient, db: mongo.Db) {
  const counts: Counts = {};
  const file = await pipeline(readDatabase(client, db, counts), createGzip(), buffer);
  return { file, counts };
}

async function* readLines(file: AsyncIterable<Buffer>): AsyncGenerator<Line> {
  const decoder = new TextDecoder(); // puts letters together that were cut in half
  let rest = '';
  for await (const part of file) {
    const lines = (rest + decoder.decode(part, { stream: true })).split('\n');
    rest = lines.pop()!; // the last piece may go on in the next part
    for (const line of lines) yield EJSON.parse(line, { relaxed: false }) as Line;
  }
}

/** Puts a copy into an EMPTY database. It never changes or deletes existing data. */
export async function restoreBackup(file: Readable, db: mongo.Db): Promise<Counts> {
  if ((await collectionNames(db)).length > 0) {
    throw new Error(`The database "${db.databaseName}" is not empty, so nothing was restored`);
  }

  const counts: Counts = {};
  let expected: Counts | undefined;
  let waiting: mongo.Document[] = [];
  let current = '';
  const save = async () => {
    if (waiting.length > 0) await db.collection(current).insertMany(waiting);
    waiting = [];
  };

  await pipeline(file, createGunzip(), async (unpacked: AsyncIterable<Buffer>) => {
    for await (const line of readLines(unpacked)) {
      if (line.end) {
        expected = line.end;
      } else if (line.collection && line.document) {
        if (line.collection !== current || waiting.length === 500) await save();
        current = line.collection;
        waiting.push(line.document);
        counts[current] = (counts[current] ?? 0) + 1;
      }
    }
    await save();
  });

  if (!expected) throw new Error('The copy is incomplete: its last line is missing');
  for (const [collection, count] of Object.entries(expected)) {
    const found = counts[collection] ?? 0;
    if (found !== Number(count)) {
      throw new Error(`The copy is incomplete: ${found} of ${Number(count)} in ${collection}`);
    }
  }
  return counts;
}
