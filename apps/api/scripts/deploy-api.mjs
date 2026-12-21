/**
 * npm run deploy:api
 *
 * Packs the API, puts it on both Lambda functions, and creates the indexes that
 * the new code needs. GitHub runs this after every merge into main. On your own
 * computer it needs "aws login --profile myrentflow" first.
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { zipSync } from 'fflate';

const root = fileURLToPath(new URL('..', import.meta.url));
// On GitHub the login comes from the workflow; here, from your own profile.
const login = process.env.CI ? [] : ['--profile', process.env.AWS_PROFILE ?? 'myrentflow'];
const aws = (...args) =>
  execFileSync('aws', [...args, ...login, '--output', 'json'], { cwd: root, encoding: 'utf8' });

execFileSync(process.execPath, ['scripts/build-lambda.mjs'], { cwd: root, stdio: 'inherit' });

// One zip file, as Lambda wants it. Every file readable for everyone, also when
// it is made on Windows.
const folder = join(root, 'dist/lambda');
const files = {};
for (const entry of readdirSync(folder, { recursive: true, withFileTypes: true })) {
  if (!entry.isFile()) continue;
  const path = join(entry.parentPath, entry.name);
  const name = relative(folder, path).split(sep).join('/');
  files[name] = [readFileSync(path), { os: 3, attrs: 0o100644 << 16 }];
}
const temporary = mkdtempSync(join(tmpdir(), 'myrentflow-'));
const zip = join(temporary, 'api.zip');
writeFileSync(zip, zipSync(files, { level: 9 }));

// Every AWS call below needs a permission of the role "myrentflow-github-deploy"
// in infra/github.tf. When a call changes, check that list; when it is missing
// there, the deploy stops halfway on GitHub (docs/operations/postmortems).
//   update-function-code       lambda:UpdateFunctionCode
//   wait function-updated      lambda:GetFunctionConfiguration
//                              (not "function-updated-v2": that one needs lambda:GetFunction)
//   invoke                     lambda:InvokeFunction
try {
  for (const name of ['myrentflow-api', 'myrentflow-jobs']) {
    console.log(`Updating ${name}…`);
    aws('lambda', 'update-function-code', '--function-name', name, '--zip-file', `fileb://${zip}`);
    aws('lambda', 'wait', 'function-updated', '--function-name', name);
  }

  console.log('Creating the indexes…');
  const answer = join(temporary, 'answer.json');
  const call = JSON.parse(
    aws(
      ...['lambda', 'invoke', '--function-name', 'myrentflow-jobs'],
      ...['--cli-binary-format', 'raw-in-base64-out'],
      ...['--payload', JSON.stringify({ jobs: ['prepareDatabase'] }), answer],
    ),
  );
  const result = readFileSync(answer, 'utf8');
  if (call.FunctionError) throw new Error(`prepareDatabase failed: ${result}`);
  console.log(`Done: ${result}`);
} finally {
  rmSync(temporary, { recursive: true, force: true });
}
