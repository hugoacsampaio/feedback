#!/usr/bin/env node
/**
 * Does check-private.mjs pass on clean and allowed text, and fail (exit 1,
 * naming file:line) on each forbidden shape? The forbidden strings are built
 * at run time, so this file itself stays clean for the check it tests.
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';

const CHECK = join(dirname(fileURLToPath(import.meta.url)), 'check-private.mjs');
const at = '@';
const dot = '.';
const usersPath = '/Use' + 'rs/someone/x';
const devPath = '~/d' + 'ev/app';
const colon = ':';
const v6a = '2606:4' + '700:';
const home = '~/' + '.claude/rules/x.md';

const cases = [
  { name: 'clean text passes', text: 'nothing to see\n', code: 0 },
  { name: 'a folder scan names what it skips', text: 'x\n', code: 0, out: 'skipped (not scanned)' },
  { name: 'example.com email passes', text: `a${at}example${dot}com\n`, code: 0 },
  { name: 'noreply github email passes', text: `1+x${at}users.noreply.github${dot}com\n`, code: 0 },
  { name: 'anthropic noreply passes', text: `noreply${at}anthropic${dot}com\n`, code: 0 },
  { name: 'package@version is not an email', text: 'esbuild@0.28.2\n', code: 0 },
  {
    name: 'documentation IPs pass',
    text: ['192.0.2.1', '198.51.100.9', '203.0.113.7'].join(' ') + '\n',
    code: 0,
  },
  { name: 'loopback and 0.0.0.0 pass', text: ['127.0.0.1', '0.0.0.0'].join(' ') + '\n', code: 0 },
  { name: 'a version with four parts above 255 passes', text: '1.2.3.999\n', code: 0 },
  {
    name: 'the global rules folder path fails',
    text: `see ${home}\n`,
    code: 1,
    out: 'f.txt:1: path into',
  },
  {
    name: 'allow-next-line exempts the path',
    text: `<!-- check-private:allow-next-line -->\nsee ${home}\n`,
    code: 0,
  },
  {
    name: 'allow-next-line exempts only the next line',
    text: `<!-- check-private:allow-next-line -->\nok\nsee ${home}\n`,
    code: 1,
    out: 'f.txt:3:',
  },
  {
    name: 'allow-file exempts the path',
    text: `// check-private:allow-file\nsee ${home}\n`,
    code: 0,
  },
  {
    name: 'allow-file mentioned after line 5 does not exempt',
    text: `a\nb\nc\nd\ne\n// check-private:allow-file\nsee ${home}\n`,
    code: 1,
    out: 'f.txt:7:',
  },
  {
    name: 'allow-file does not exempt an email',
    text: `// check-private:allow-file\nsomeone${at}mail${dot}org\n`,
    code: 1,
    out: 'f.txt:2: email address',
  },
  {
    name: 'allow-next-line does not exempt an email',
    text: `// check-private:allow-next-line\nsomeone${at}mail${dot}org\n`,
    code: 1,
    out: 'f.txt:2: email address',
  },
  {
    name: 'allow-file does not exempt a public IPv4',
    text: `// check-private:allow-file\n${['8', '8', '8', '8'].join(dot)}\n`,
    code: 1,
    out: 'f.txt:2: IPv4 address',
  },
  {
    name: 'allow-next-line does not exempt a public IPv4',
    text: `// check-private:allow-next-line\n${['8', '8', '8', '8'].join(dot)}\n`,
    code: 1,
    out: 'f.txt:2: IPv4 address',
  },
  {
    name: 'allow-file does not exempt a private-list word',
    text: '// check-private:allow-file\nthe Zorp word\n',
    code: 1,
    out: 'f.txt:2: private-list word #1',
    list: 'zorp\n',
  },
  {
    name: 'allow-next-line does not exempt a private-list word',
    text: '// check-private:allow-next-line\nthe Zorp word\n',
    code: 1,
    out: 'f.txt:2: private-list word #1',
    list: 'zorp\n',
  },
  {
    name: 'a home folder path fails',
    text: `at ${usersPath}\n`,
    code: 1,
    out: 'f.txt:1: absolute path',
  },
  {
    name: 'a tilde dev path fails',
    text: `at ${devPath}\n`,
    code: 1,
    out: 'f.txt:1: absolute path',
  },
  {
    name: 'a public IPv6 address fails',
    text: `host ${v6a}4700${colon}:1111 up\n`,
    code: 1,
    out: 'f.txt:1: IPv6 address',
  },
  {
    name: 'a full-form IPv6 address fails',
    text: `${v6a}4700:0:0:0:0:1111\n`,
    code: 1,
    out: 'f.txt:1: IPv6 address',
  },
  { name: 'documentation IPv6 passes', text: '2001:db8::1 and 2001:DB8:0:0::5\n', code: 0 },
  { name: 'IPv6 loopback passes', text: 'bind ::1\n', code: 0 },
  {
    name: 'times and CSS pseudo-elements are not IPv6',
    text: 'at 12:30:45 and a::after {}\n',
    code: 0,
  },
  {
    name: 'other email fails',
    text: `ok\nsomeone${at}mail${dot}org\n`,
    code: 1,
    out: 'f.txt:2: email address',
  },
  {
    name: 'public IPv4 fails',
    text: ['8', '8', '8', '8'].join(dot) + '\n',
    code: 1,
    out: 'f.txt:1: IPv4 address',
  },
  {
    name: 'private word fails',
    text: 'the Zorp word\n',
    code: 1,
    out: 'f.txt:1: private-list word #1',
    list: 'zorp\n',
  },
  {
    name: 'private word is not echoed',
    text: 'the Zorp word\n',
    code: 1,
    hide: 'zorp',
    list: 'zorp\n',
  },
];

let failed = 0;
for (const c of cases) {
  const dir = mkdtempSync(join(tmpdir(), 'check-private-'));
  let code = 0;
  let out;
  let listDir;
  try {
    writeFileSync(join(dir, 'f.txt'), c.text);
    const args = [CHECK, '--root', dir, '--private', join(dir, 'none.txt')];
    if (c.list !== undefined) {
      listDir = mkdtempSync(join(tmpdir(), 'check-private-list-'));
      writeFileSync(join(listDir, 'list.txt'), c.list);
      args[4] = join(listDir, 'list.txt');
    } else writeFileSync(join(dir, 'none.txt'), '');
    try {
      out = execFileSync(process.execPath, args, {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
      });
    } catch (err) {
      code = err.status ?? 1;
      out = `${err.stdout ?? ''}${err.stderr ?? ''}`;
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
    if (listDir) rmSync(listDir, { recursive: true, force: true });
  }
  const ok =
    code === c.code &&
    (c.out === undefined || out.includes(c.out)) &&
    (c.hide === undefined || !out.toLowerCase().includes(c.hide));
  if (!ok) {
    failed += 1;
    console.error(`FAIL ${c.name}: exit ${code}\n${out}`);
  }
}
if (failed > 0) process.exit(1);
console.log(`check-private selftest: ${cases.length} cases passed`);
