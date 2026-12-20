#!/usr/bin/env node
/**
 * Does check-ci-twin.mjs pass on a matching pair and fail on each kind of
 * drift, with the sentence that names it?
 *
 * Declared as one
 * `const cases = [ … ];` with a two-space `[` per case.
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';

const CHECK = join(dirname(fileURLToPath(import.meta.url)), 'check-ci-twin.mjs');

const yml = (steps) =>
  `# npm run check is only a comment here\njobs:\n  check:\n    steps:\n      - run: npm ci\n${steps
    .map((s) => `      - if: x\n        run: npm run ${s}  # npm run hidden\n`)
    .join('')}`;

function run(ymlText, checkCi) {
  const dir = mkdtempSync(join(tmpdir(), 'ci-twin-'));
  try {
    mkdirSync(join(dir, '.github/workflows'), { recursive: true });
    if (ymlText !== null) writeFileSync(join(dir, '.github/workflows/gate.yml'), ymlText);
    const scripts = checkCi === null ? {} : { 'check:ci': checkCi };
    writeFileSync(join(dir, 'package.json'), JSON.stringify({ scripts }));
    try {
      return {
        code: 0,
        out: execFileSync(process.execPath, [CHECK, '--root', dir], {
          encoding: 'utf8',
          stdio: ['ignore', 'pipe', 'pipe'],
        }),
      };
    } catch (err) {
      return { code: err.status ?? 1, out: `${err.stdout ?? ''}${err.stderr ?? ''}` };
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const same = 'npm run a && npm run b && npm run c';
const cases = [
  [
    'a matching pair passes, and comments are not steps',
    yml(['a', 'b', 'c']),
    same,
    0,
    'ok, check:ci runs the 3 gate.yml steps in order: a, b, c',
  ],
  [
    'a step missing locally fails',
    yml(['a', 'b', 'c']),
    'npm run a && npm run b',
    1,
    'check:ci does not match gate.yml',
  ],
  ['an extra local step fails', yml(['a', 'b']), same, 1, 'check:ci runs: a, b, c'],
  [
    'a different order fails',
    yml(['a', 'b', 'c']),
    'npm run a && npm run c && npm run b',
    1,
    'gate.yml runs: a, b, c',
  ],
  ['a missing check:ci fails', yml(['a']), null, 1, 'no "check:ci" script'],
  ['an empty workflow fails', yml([]), same, 1, 'nothing to compare'],
  ['a missing workflow fails', null, same, 1, 'cannot read .github/workflows/gate.yml'],
  [
    'a second job is not part of the twin',
    `${yml(['a', 'b'])}  canary:\n    steps:\n      - run: npm run check\n`,
    'npm run a && npm run b',
    0,
    'ok, check:ci runs the 2 gate.yml steps in order: a, b',
  ],
  [
    'a workflow with no check job fails and names the job',
    'jobs:\n  build:\n    steps:\n      - run: npm run a\n',
    'npm run a',
    1,
    'gate.yml has no job named "check"',
  ],
];

let failures = 0;
for (const [name, ymlText, ci, code, msg] of cases) {
  const r = run(ymlText, ci);
  const ok = r.code === code && r.out.includes(msg);
  if (!ok) failures += 1;
  console.log(
    `${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : `\n     exit ${r.code} (wanted ${code}): ${r.out.trim()}\n     wanted text: ${msg}`}`,
  );
}
console.log(`\ncheck-ci-twin selftest: ${cases.length - failures}/${cases.length}`);
process.exit(failures === 0 ? 0 : 1);
