#!/usr/bin/env node
/**
 * Fails when a file in this repo holds something private.
 *
 *   - an email address other than *@example.com, *@users.noreply.github.com
 *     and noreply@anthropic.com
 *   - an IPv4 address outside the documentation ranges (192.0.2.0/24,
 *     198.51.100.0/24, 203.0.113.0/24), loopback (127/8) and 0.0.0.0
 *   - an IPv6 address outside 2001:db8::/32 and ::1
 *   - an absolute path into a home folder (the macOS users folder or a tilde dev folder)
 *   - a path into the owner's global rules folder, unless exempted (see scanLine)
 *   - any word from an optional private list kept outside the repo, one word
 *     per line, case-insensitive: `--private <file>`, else
 *     ~/.config/feedback/private-words.txt when it exists
 *
 * Never scans .dev.vars or the generated worker-configuration.d.ts.
 * The list is the owner's, so the generic rules run for everybody (CI included)
 * and the owner's laptop also runs the list. Prints file:line for each hit and
 * exits 1; prints only the rule and the position, never the matched private
 * word, so a log never repeats it.
 *
 * Scans the files git tracks when run inside a checkout, else every file under
 * the folder (an exported archive has no .git). Usage:
 *   node scripts/check-private.mjs [--root <dir>] [--private <file>]
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, relative, resolve } from 'node:path';

const SKIP_NOTICE =
  'skipped (not scanned): .dev.vars, worker-configuration.d.ts (generated), and folders named .git, node_modules, dist, .wrangler, worktrees';
const SKIP_DIRS = new Set(['.git', 'node_modules', 'dist', '.wrangler', 'worktrees']);
const SKIP_FILES = new Set(['.dev.vars', 'worker-configuration.d.ts']);
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g;
// IPv6: either all eight groups, or a shorthand with "::" and at least one hex group.
const IPV6 =
  /(?<![\w:.])(?:(?:[0-9a-f]{1,4}:){7}[0-9a-f]{1,4}|(?:[0-9a-f]{0,4}:){1,7}:(?:[0-9a-f]{1,4}(?::[0-9a-f]{1,4}){0,6})?)(?![\w:])/gi;
const IPV4 = /(?<![\w.])(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})(?![\w]|\.\d)/g;

function argValue(name) {
  const i = process.argv.indexOf(name);
  return i === -1 ? undefined : process.argv[i + 1];
}

const root = resolve(argValue('--root') ?? '.');
const explicitList = argValue('--private');
const listPath = explicitList ?? join(homedir(), '.config', 'feedback', 'private-words.txt');

function listFiles() {
  if (existsSync(join(root, '.git'))) {
    const out = execFileSync('git', ['-C', root, 'ls-files', '-z'], { encoding: 'utf8' });
    return out.split('\0').filter(Boolean);
  }
  const found = [];
  const walk = (dir) => {
    for (const name of readdirSync(dir)) {
      const full = join(dir, name);
      if (statSync(full).isDirectory()) {
        if (!SKIP_DIRS.has(name)) walk(full);
      } else found.push(relative(root, full));
    }
  };
  walk(root);
  return found;
}

function emailAllowed(email) {
  const lower = email.toLowerCase();
  return (
    lower.endsWith('@example.com') ||
    lower.endsWith('@users.noreply.github.com') ||
    lower === 'noreply@anthropic.com'
  );
}

function ipAllowed(parts) {
  const [a, b, c] = parts;
  if (a === 127 || parts.every((p) => p === 0)) return true;
  return (
    (a === 192 && b === 0 && c === 2) ||
    (a === 198 && b === 51 && c === 100) ||
    (a === 203 && b === 0 && c === 113)
  );
}

// Absolute paths into a home folder. Built from parts so this file does not hold the strings it forbids.
const HOME_PATHS = ['/Use' + 'rs/', '~/d' + 'ev/'];

function ipv6Allowed(address) {
  const lower = address.toLowerCase();
  return lower === '::1' || lower.startsWith('2001:db8:') || lower.startsWith('2001:db8::');
}

// The owner's global rules folder. Built from parts so this file does not hold the string it forbids.
const HOME_RULES = '~/' + '.claude';

/**
 * Returns "rule" strings for one line; the private word itself is never returned.
 * `allowHome` exempts the one rule about the owner's global rules folder: a
 * line after a "check-private:allow-next-line" marker, or any line of a file
 * that carries "check-private:allow-file" in its first five lines (the doctor, which reads that folder).
 */
export function scanLine(line, words, allowHome = false) {
  const hits = [];
  if (!allowHome && line.includes(HOME_RULES))
    hits.push("path into the owner's global rules folder");
  for (const m of line.matchAll(EMAIL)) if (!emailAllowed(m[0])) hits.push('email address');
  for (const m of line.matchAll(IPV4)) {
    const parts = m.slice(1, 5).map(Number);
    if (parts.every((p) => p <= 255) && !ipAllowed(parts)) hits.push('IPv4 address');
  }
  for (const m of line.matchAll(IPV6)) {
    if (/[0-9a-f]/i.test(m[0]) && !ipv6Allowed(m[0])) hits.push('IPv6 address');
  }
  if (HOME_PATHS.some((p) => line.includes(p))) hits.push('absolute path into a home folder');
  const lower = line.toLowerCase();
  words.forEach((w, i) => {
    if (lower.includes(w)) hits.push(`private-list word #${i + 1}`);
  });
  return hits;
}

function loadWords() {
  if (!existsSync(listPath)) {
    if (explicitList) {
      console.error(`check-private: private list not found: ${explicitList}`);
      process.exit(1);
    }
    console.log('check-private: no private list, running the generic rules only');
    return [];
  }
  const words = readFileSync(listPath, 'utf8')
    .split('\n')
    .map((l) => l.trim().toLowerCase())
    .filter(Boolean);
  console.log(`check-private: private list loaded (${words.length} entries)`);
  return words;
}

console.log(
  existsSync(join(root, '.git'))
    ? 'check-private: scope is the files git tracks'
    : `check-private: scope is every file in the folder; ${SKIP_NOTICE}`,
);
const words = loadWords();
let bad = 0;
for (const file of listFiles()) {
  const name = file.split('/').pop() ?? file;
  if (SKIP_FILES.has(name)) continue;
  let text;
  try {
    text = readFileSync(join(root, file), 'utf8');
  } catch {
    continue;
  }
  if (text.includes('\0')) continue;
  const fileAllowed = text
    .split('\n')
    .slice(0, 5)
    .some((l) => l.includes('check-private:allow-file'));
  const lines = text.split('\n');
  lines.forEach((line, i) => {
    const allowHome = fileAllowed || (lines[i - 1] ?? '').includes('check-private:allow-next-line');
    for (const rule of scanLine(line, words, allowHome)) {
      console.error(`${file}:${i + 1}: ${rule}`);
      bad += 1;
    }
  });
}
if (bad > 0) {
  console.error(`check-private: ${bad} hit(s)`);
  process.exit(1);
}
console.log('check-private: clean');
