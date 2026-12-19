import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';

/**
 * Runs Vitest, and starts it again if it dies from one known Windows crash.
 *
 * On Windows the test process sometimes stops with 0xC0000409 before reporting
 * any test. The cause is not known; CI (Linux) has not shown it. Only that exit
 * code is retried: a failing test exits with 1 and is reported straight away.
 */
const WINDOWS_CRASH = 0xc0000409;
const MAX_ATTEMPTS = 4;

const vitestDir = path.dirname(createRequire(import.meta.url).resolve('vitest/package.json'));
const command = [path.join(vitestDir, 'vitest.mjs'), 'run', ...process.argv.slice(2)];

let exitCode = 1;
for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
  const { status } = spawnSync(process.execPath, command, { stdio: 'inherit' });
  exitCode = status ?? 1; // null: stopped by a signal such as Ctrl+C
  if (process.platform !== 'win32' || exitCode !== WINDOWS_CRASH) break;
  console.warn(`\nThe test process crashed (0xC0000409), attempt ${attempt} of ${MAX_ATTEMPTS}.\n`);
}
process.exitCode = exitCode === WINDOWS_CRASH ? 1 : exitCode;
