/**
 * `npm run bugs` — the shell.
 *
 * Thin on purpose: read `.dev.vars`, resolve config, hand off to
 * `scripts/lib/bugs.ts`, print, exit. Everything that decides *what* to print
 * lives there and is tested against the real Worker; this file only decides
 * *where the token and endpoint come from*, which is local-process plumbing a
 * test in workerd cannot exercise anyway.
 */

import { execFile } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { parseDevVars, resolveConfig, run } from './lib/bugs.ts';

const execFileAsync = promisify(execFile);

/**
 * Creates the issue, by spawning `gh`.
 *
 * `execFile`, never a shell. The title and body are a reporter's words and go
 * across as separate argv entries, so a body containing backticks or a
 * semicolon is an issue body rather than a command. This is the one place in
 * this repo where reporter text reaches a subprocess, which is why it is the
 * one place that says so.
 *
 * `gh` rather than a stored GitHub token: it is already authenticated on this
 * machine, and a second credential is a second thing to rotate and leak.
 */
/**
 * Whether an issue in `repo` already cites this report. Searched rather than
 * stored: the issue body carries the report id, so the tracker is its own
 * record of what has been filed and there is no second place to keep in step.
 */
async function findIssue(repo: string, needle: string) {
  try {
    const { stdout } = await execFileAsync(
      'gh',
      ['issue', 'list', '--repo', repo, '--state', 'all', '--search', needle, '--json', 'url'],
      { timeout: 30_000 },
    );
    const rows = JSON.parse(stdout) as { url: string }[];
    return { ok: true, value: rows[0]?.url ?? null } as const;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { ok: false, message: `gh issue list failed: ${message}` } as const;
  }
}

async function createIssue(issue: { repo: string; title: string; body: string }) {
  try {
    const { stdout } = await execFileAsync(
      'gh',
      ['issue', 'create', '--repo', issue.repo, '--title', issue.title, '--body', issue.body],
      { timeout: 30_000 },
    );
    const url = stdout.trim().split('\n').pop() ?? '';
    return url === ''
      ? ({ ok: false, message: 'gh created the issue but printed no URL' } as const)
      : ({ ok: true, value: url } as const);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    // `gh` says useful things on failure — not authenticated, no such repo, no
    // issues enabled — so its own words are passed through rather than replaced.
    return { ok: false, message: `gh issue create failed: ${message}` } as const;
  }
}

const root = path.join(import.meta.dirname, '..');

async function loadDevVars(): Promise<Record<string, string>> {
  try {
    return parseDevVars(await readFile(path.join(root, '.dev.vars'), 'utf8'));
  } catch {
    return {};
  }
}

const devVars = await loadDevVars();
const { token, endpoint } = resolveConfig(process.env, devVars);

if (token === undefined || token === '') {
  console.error('No FEEDBACK_TOKEN set.');
  console.error('');
  console.error('Put one in .dev.vars (gitignored):');
  console.error('');
  console.error('  FEEDBACK_TOKEN=whatever-you-set-with-wrangler-secret-put');
  console.error('');
  console.error('It must match the token deployed with `wrangler secret put FEEDBACK_TOKEN`.');
  process.exit(1);
}

const result = await run(process.argv.slice(2), {
  fetch,
  endpoint,
  token,
  now: Date.now(),
  color: process.stdout.isTTY === true,
  columns: process.stdout.columns,
  createIssue,
  findIssue,
});

for (const line of result.out) console.log(line);
for (const line of result.err) console.error(line);
process.exit(result.code);
