#!/usr/bin/env node
/**
 * `npm run check:ci` is the local twin of the CI gate. This check fails when
 * the two drift apart.
 *
 * It reads the `npm run <script>` steps in `.github/workflows/gate.yml`, in
 * file order, and the `npm run <script>` parts of the `check:ci` line in
 * `package.json`. The two lists must match name for name, in the same order.
 * CI minutes cost money, so the local twin must run what CI runs, and it is run
 * before a push.
 *
 * A copy of a script shared across several repos, so each repo with a
 * `gate.yml` can carry it.
 *
 * It reads the steps of one job, `check` by default, so a second job such as
 * a weekly canary is not part of the twin.
 *
 * Usage: node scripts/check-ci-twin.mjs [--root <dir>] [--job <name>]
 * Exits 1 on a mismatch, a missing file or an empty list.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const args = process.argv.slice(2);
const rootAt = args.indexOf('--root');
const root = rootAt >= 0 ? args[rootAt + 1] : '.';

function fail(message) {
  console.error(`check-ci-twin: FAIL: ${message}`);
  process.exit(1);
}

function read(path) {
  try {
    return readFileSync(join(root, path), 'utf8');
  } catch {
    return fail(`cannot read ${path}`);
  }
}

const npmRuns = (text) => [...text.matchAll(/\bnpm run ([\w:.-]+)/g)].map((m) => m[1]);

// Only the gate job counts (v2.12.1). example-app and example-guides add a
// weekly canary job whose `npm run check` is not part of a push's gate.
const jobAt = args.indexOf('--job');
const job = jobAt >= 0 ? args[jobAt + 1] : 'check';
const lines = read('.github/workflows/gate.yml')
  .split('\n')
  .filter((line) => !line.trim().startsWith('#'))
  .map((line) => line.replace(/\s#\s.*$/, ''));
const start = lines.findIndex((l) => l === `  ${job}:` || l.startsWith(`  ${job}: `));
if (start < 0)
  fail(`gate.yml has no job named "${job}" under jobs:, so there is nothing to compare`);
const end = lines.findIndex((l, i) => i > start && /^(?: {2}[^\s]|[^\s])/.test(l));
const ciSteps = npmRuns(lines.slice(start + 1, end < 0 ? lines.length : end).join('\n'));

let scripts;
try {
  scripts = JSON.parse(read('package.json')).scripts ?? {};
} catch {
  scripts = fail('package.json is not valid JSON');
}
const line = scripts['check:ci'];
if (typeof line !== 'string') fail('package.json has no "check:ci" script');
const localSteps = npmRuns(line);

if (ciSteps.length === 0)
  fail(`gate.yml's ${job} job has no "npm run" step, so there is nothing to compare`);
if (ciSteps.join(' ') !== localSteps.join(' ')) {
  fail(
    `check:ci does not match gate.yml.\n  gate.yml runs: ${ciSteps.join(', ')}\n  check:ci runs: ${localSteps.join(', ') || '(nothing)'}`,
  );
}
console.log(
  `check-ci-twin: ok, check:ci runs the ${ciSteps.length} gate.yml steps in order: ${ciSteps.join(', ')}`,
);
