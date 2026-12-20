/**
 * `npm run nag` — the count, where I already work.
 *
 * The half of the alert that needs no network service, no credential anywhere
 * but this laptop, and no GitHub. Meant to be cheap enough to put in a shell
 * startup or a session hook, which sets two rules it must never break:
 *
 * **It always exits 0.** This is the one script in the repo that deliberately
 * does not follow CLAUDE.md's "every check exits 1 rather than merely
 * printing" — because it is not a check. A shell hook that exits non-zero on a
 * flaky network paints an error on every new terminal, and the fix people reach
 * for is deleting the hook. The gate is `npm run check`; this is a reminder.
 *
 * **It prints nothing when there is nothing.** Silence is the all-clear. A line
 * that appears every single time stops being read within a week, and then the
 * week it says something different it is not read either.
 */

import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { parseDevVars, resolveConfig } from './lib/bugs.ts';
import { renderNag, toLanes, type Summary } from './lib/notify.ts';

const root = path.join(import.meta.dirname, '..');

async function loadDevVars(): Promise<Record<string, string>> {
  try {
    return parseDevVars(await readFile(path.join(root, '.dev.vars'), 'utf8'));
  } catch {
    return {};
  }
}

const { token, endpoint } = resolveConfig(process.env, await loadDevVars());

// No token is not an error here. It means this checkout has never been wired to
// a deployment, which is a perfectly ordinary state for a fresh clone and is
// not something to shout about every time a shell opens.
if (token === undefined || token === '') process.exit(0);

try {
  const response = await fetch(`${endpoint}/reports/summary`, {
    headers: { Authorization: `Bearer ${token}` },
    // A shell prompt that hangs on a slow network is worse than one that says
    // nothing. Two seconds is longer than the request takes and shorter than
    // anyone waits before wondering what is wrong with their terminal.
    signal: AbortSignal.timeout(2000),
  });
  if (!response.ok) process.exit(0);

  const summary = (await response.json()) as Summary;
  for (const line of renderNag(toLanes(summary), Date.now())) console.log(line);
} catch {
  // Offline, asleep, DNS, a deploy in progress. None of them are mine to report
  // from a shell prompt.
}

process.exit(0);
