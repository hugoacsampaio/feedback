#!/usr/bin/env node
/**
 * Does check-undeployed-screens.mjs fail on a screen change older than the
 * limit, name it, and pass on everything else?
 *
 * Each case builds a scratch repo with dated commits on a branch off `base`,
 * writes the `screens` settings the case names, runs the check with a fixed
 * `--now`, and asserts the exit code and the message that names the verdict.
 * Declared as one `const cases = [ … ];` with a two-space `[` per case.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const CHECK = join(dirname(fileURLToPath(import.meta.url)), 'check-undeployed-screens.mjs');
const NOW = 1_800_000_000;
const DAY = 86400;
const PATHS = ['src/components/', 'src/pages/', 'src/lib/guide/', 'rules.yaml'];
const CONFIG = { screens: { paths: PATHS, base: 'base' } };

function repo(commits, config) {
  const dir = mkdtempSync(join(tmpdir(), 'undeployed-'));
  const git = (args, env = {}) =>
    execFileSync('git', args, { cwd: dir, env: { ...process.env, ...env }, stdio: 'pipe' });
  git(['init', '-q', '-b', 'base']);
  git(['config', 'user.email', 't@t']);
  git(['config', 'user.name', 't']);
  writeFileSync(join(dir, 'README.md'), 'x\n');
  if (config !== undefined)
    writeFileSync(
      join(dir, 'doctor.config.json'),
      typeof config === 'string' ? config : JSON.stringify(config),
    );
  git(['add', '.']);
  git(['commit', '-q', '-m', 'base']);
  git(['switch', '-q', '-c', 'work']);
  for (const [i, c] of commits.entries()) {
    const path = join(dir, c.file);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, `${i}\n`);
    const when = `@${NOW - c.daysAgo * DAY} +0000`;
    git(['add', '.']);
    git(['commit', '-q', '-m', `c${i}`], { GIT_COMMITTER_DATE: when, GIT_AUTHOR_DATE: when });
  }
  return dir;
}

const check =
  (commits, { config = CONFIG, args = [] } = {}) =>
  () => {
    const dir = repo(commits, config);
    try {
      const r = spawnSync(process.execPath, [CHECK, '--days', '2', '--now', String(NOW), ...args], {
        cwd: dir,
        encoding: 'utf8',
      });
      return { code: r.status, out: `${r.stdout}${r.stderr}` };
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  };

const cases = [
  [
    'a screen change three days old is over',
    check([{ file: 'src/components/A.tsx', daysAgo: 3 }]),
    1,
    /OVER: a screen change waited 3\.0 day\(s\) undeployed \(limit 2\)/,
  ],
  [
    'a screen change one day old is within',
    check([{ file: 'src/pages/index.astro', daysAgo: 1 }]),
    0,
    /1 change\(s\) a screen\. OK: the oldest waited 1\.0 day\(s\), within 2/,
  ],
  [
    'a test file five days old does not count',
    check([{ file: 'src/components/A.test.tsx', daysAgo: 5 }]),
    0,
    /examined 1 commit\(s\).*0 change\(s\) a screen\. OK\./,
  ],
  [
    'a document five days old does not count',
    check([{ file: 'DECISIONS.md', daysAgo: 5 }]),
    0,
    /examined 1 commit\(s\).*0 change\(s\) a screen\. OK\./,
  ],
  [
    'a single-file path counts that file',
    check([{ file: 'rules.yaml', daysAgo: 4 }]),
    1,
    /OVER: a screen change waited 4\.0 day/,
  ],
  [
    'the oldest screen change decides, not the newest',
    check([
      { file: 'src/lib/guide/content.ts', daysAgo: 5 },
      { file: 'src/components/B.tsx', daysAgo: 0 },
    ]),
    1,
    /2 change\(s\) a screen[\s\S]*OVER: a screen change waited 5\.0 day/,
  ],
  [
    'nothing off base examines nothing and says so',
    check([]),
    0,
    /examined 0 commit\(s\).*0 change\(s\) a screen\. OK\./,
  ],
  [
    'the configured paths decide what is a screen',
    check([{ file: 'app/views/Home.tsx', daysAgo: 5 }], {
      config: { screens: { paths: ['app/views/'], base: 'base' } },
    }),
    1,
    /1 change\(s\) a screen[\s\S]*OVER: a screen change waited 5\.0 day/,
  ],
  [
    'a --path replaces the configured paths',
    check([{ file: 'src/components/A.tsx', daysAgo: 5 }], {
      args: ['--path', 'app/views/', '--base', 'base'],
    }),
    0,
    /examined 1 commit\(s\).*0 change\(s\) a screen\. OK\./,
  ],
  [
    'no screens key is a configuration error, never a pass',
    check([{ file: 'src/components/A.tsx', daysAgo: 5 }], { config: {} }),
    2,
    /doctor\.config\.json has no `screens` key/,
  ],
  [
    'an empty path list is an error, because it examines nothing',
    check([], { config: { screens: { paths: [] } } }),
    2,
    /`screens\.paths` in doctor\.config\.json is missing or empty/,
  ],
  [
    'a repo that declares no screens says why and passes',
    check([], { config: { screens: { none: 'a plugin, no pages' } } }),
    0,
    /this repo declares no screens: a plugin, no pages/,
  ],
  [
    'a config that does not parse is an error',
    check([], { config: '{ nope' }),
    2,
    /doctor\.config\.json does not parse/,
  ],
  [
    'an excluded folder inside a screen path does not count',
    check([{ file: 'src/components/guide/Help.astro', daysAgo: 5 }], {
      config: {
        screens: { paths: ['src/components/'], exclude: ['src/components/guide/'], base: 'base' },
      },
    }),
    0,
    /examined 1 commit\(s\).*0 change\(s\) a screen\. OK\./,
  ],
  [
    'the rest of the screen path still counts beside an exclude',
    check([{ file: 'src/components/A.tsx', daysAgo: 5 }], {
      config: {
        screens: { paths: ['src/components/'], exclude: ['src/components/guide/'], base: 'base' },
      },
    }),
    1,
    /OVER: a screen change waited 5\.0 day/,
  ],
  [
    'an --exclude flag drops a configured screen path',
    check([{ file: 'src/pages/help.astro', daysAgo: 5 }], {
      args: ['--exclude', 'src/pages/help.astro'],
    }),
    0,
    /examined 1 commit\(s\).*0 change\(s\) a screen\. OK\./,
  ],
  [
    'an exclude that is not a list is an error',
    check([], { config: { screens: { paths: PATHS, exclude: 'src/' } } }),
    2,
    /`screens\.exclude` in doctor\.config\.json must be a list/,
  ],
  [
    'a missing base is a git error',
    check([], { args: ['--base', 'no-such-branch'] }),
    2,
    /cannot read no-such-branch\.\.HEAD/,
  ],
];

let failures = 0;
for (const [name, fn, code, pattern] of cases) {
  const r = fn();
  const ok = r.code === code && pattern.test(r.out);
  if (!ok) failures++;
  console.log(
    `${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : `\n     exit ${r.code} (wanted ${code}): ${r.out.trim()}`}`,
  );
}
console.log(`\ncheck-undeployed-screens selftest: ${cases.length - failures}/${cases.length}`);
process.exit(failures === 0 ? 0 : 1);
