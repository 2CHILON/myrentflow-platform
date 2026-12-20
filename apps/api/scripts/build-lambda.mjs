/**
 * npm run build:lambda
 *
 * Packs the API for AWS Lambda into dist/lambda: our code and the libraries it
 * uses, joined into a few files. Starting takes less time when there are fewer
 * files to open. The folder contains no settings and no passwords.
 *
 * `--local` also packs the password library for this computer, to try it here.
 */
import { cp, mkdir, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { build } from 'esbuild';

const out = 'dist/lambda';
await rm(out, { recursive: true, force: true });

await build({
  entryPoints: { api: 'src/lambda/api.ts', jobs: 'src/lambda/jobs.ts' },
  outdir: out,
  bundle: true,
  splitting: true, // what both functions need is stored once
  format: 'esm',
  platform: 'node',
  target: 'node24',
  outExtension: { '.js': '.mjs' },
  minify: true,
  keepNames: true, // readable names in error messages
  // Compiled for each kind of computer, so it cannot be joined with the rest.
  external: ['argon2'],
  // Older libraries load others with require(), which modules do not have by themselves.
  banner: {
    js: "import { createRequire as __createRequire } from 'node:module'; const require = __createRequire(import.meta.url);",
  },
  logLevel: 'warning',
});

// argon2 itself: only the version for Lambda's computers (Linux, Intel or AMD).
const require = createRequire(import.meta.url);
const argon2 = dirname(require.resolve('argon2'));
const target = join(out, 'node_modules');
const copy = (from, to) => cp(from, join(target, to), { recursive: true });
await mkdir(target, { recursive: true });
for (const file of ['package.json', 'argon2.cjs', 'LICENSE']) {
  await copy(join(argon2, file), `argon2/${file}`);
}
const platforms = new Set(['linux-x64']);
if (process.argv.includes('--local')) platforms.add(`${process.platform}-${process.arch}`);
for (const platform of platforms) {
  await copy(join(argon2, 'prebuilds', platform), `argon2/prebuilds/${platform}`);
}
const fromArgon2 = createRequire(join(argon2, 'package.json'));
for (const library of ['@phc/format', 'node-gyp-build']) {
  await copy(dirname(fromArgon2.resolve(library)), library);
}
console.log(`Packed for Lambda in apps/api/${out}`);
