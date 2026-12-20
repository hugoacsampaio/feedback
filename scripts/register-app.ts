/**
 * `npm run register` — the shell.
 *
 * Thin on purpose, exactly like `scripts/bugs.ts`: it turns one SQL statement
 * into one `wrangler d1 execute` invocation and back into rows. Everything that
 * decides *what* the statement is lives in `scripts/lib/register-app.ts` and is
 * tested against a real D1.
 *
 * Why a subprocess rather than an HTTP route: registering an app is a
 * once-per-app admin act performed at deploy time by somebody who already holds
 * the account credentials. A `POST /apps` would be a fifth route the brief does
 * not list, reachable from the internet, guarded by the same token that reads
 * every report — a mutation surface bought for nothing. See DECISIONS.md.
 *
 * The shapes below were checked against the installed wrangler, not assumed:
 *   success →  [ { "results": [ … ], "success": true, "meta": { … } } ]
 *   failure →  { "error": { "text": "no such table: apps: SQLITE_ERROR" } }, exit 1
 */

import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { run, type Target } from './lib/register-app.ts';

const root = path.join(import.meta.dirname, '..');

// Resolved rather than spawning `npx wrangler`: this is the copy in
// devDependencies, it needs no network, and it cannot silently become a
// different version than the one `npm run check` ran against.
const WRANGLER = path.join(root, 'node_modules', '.bin', 'wrangler');

interface Spawned {
  code: number;
  stdout: string;
  stderr: string;
}

function wrangler(args: string[]): Promise<Spawned> {
  return new Promise((resolve, reject) => {
    const child = spawn(WRANGLER, args, { cwd: root, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk: Buffer) => (stdout += chunk.toString()));
    child.stderr.on('data', (chunk: Buffer) => (stderr += chunk.toString()));
    child.on('error', reject);
    child.on('close', (code) => resolve({ code: code ?? 1, stdout, stderr }));
  });
}

/** The JSON wrangler prints, from the first bracket on — any banner is skipped. */
function parseJson(stdout: string): unknown {
  const start = stdout.search(/[[{]/);
  if (start === -1) return null;
  try {
    return JSON.parse(stdout.slice(start));
  } catch {
    return null;
  }
}

function failureMessage({ stdout, stderr }: Spawned): string {
  const parsed = parseJson(stdout) as { error?: { text?: unknown } } | null;
  const text = parsed?.error?.text;
  if (typeof text === 'string') {
    // The one failure worth a hint, because it is the expected state of a fresh
    // clone rather than a mistake — and it cost a minute the first time.
    if (text.includes('no such table')) {
      return `${text}\n\nRun the migrations first:\n\n  npx wrangler d1 migrations apply DB --local`;
    }
    return text;
  }
  const fallback = stderr.trim() || stdout.trim();
  return fallback === '' ? 'wrangler failed with no output' : fallback;
}

async function exec(statement: string, target: Target): Promise<Record<string, unknown>[]> {
  // `-y` answers wrangler's own confirmation. The deliberate act is `--remote`
  // on the command line above this; being asked twice for the same decision is
  // how a prompt gets clicked through without being read.
  const result = await wrangler([
    'd1',
    'execute',
    'DB', // the binding, so the database name lives only in wrangler.jsonc
    `--${target}`,
    '--json',
    '-y',
    '--command',
    statement,
  ]);

  if (result.code !== 0) throw new Error(failureMessage(result));

  const parsed = parseJson(result.stdout);
  if (!Array.isArray(parsed)) return [];
  const first = parsed[0] as { results?: unknown } | undefined;
  return Array.isArray(first?.results) ? (first.results as Record<string, unknown>[]) : [];
}

if (!existsSync(WRANGLER)) {
  console.error('wrangler is not installed — run `npm install` first.');
  process.exit(1);
}

try {
  const result = await run(process.argv.slice(2), { exec, now: Date.now() });
  for (const line of result.out) console.log(line);
  for (const line of result.err) console.error(line);
  process.exit(result.code);
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
}
