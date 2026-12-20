/**
 * `npm run bugs` — the pure core.
 *
 * Everything that can be tested against the real Worker lives here: argument
 * parsing, the two HTTP calls, and rendering. Nothing here touches `node:fs`,
 * `process.argv` or `process.exit` — `run()` takes argv and a `Deps` bag
 * instead, so `test/bugs.test.ts` can drive it with `SELF.fetch` from
 * `cloudflare:test` and get the real route, the real auth and the real D1 in
 * the assertion, not a mock of them. `scripts/bugs.ts` is the thin shell that
 * wires this to the actual process.
 */

import {
  isKind,
  isStatus,
  KINDS,
  STATUSES,
  type Report,
  type Status,
} from '../../src/lib/schema.ts';

export interface Deps {
  fetch: typeof fetch;
  endpoint: string;
  token: string;
  /** Injected rather than read from `Date.now()`, so "2h ago" is deterministic. */
  now: number;
  color: boolean;
  /** Wrap width source; `process.stdout.columns` in the shell, fixed in tests. */
  columns?: number;
  /**
   * Creates an issue and returns its URL. Absent inside workerd, where
   * `test/bugs.test.ts` runs and there is no process to spawn `gh` with — so
   * `--file` reports that filing is unavailable rather than crashing, and every
   * other command stays testable against the real Worker.
   */
  createIssue?: (issue: {
    repo: string;
    title: string;
    body: string;
  }) => Promise<{ ok: true; value: string } | { ok: false; message: string }>;
  /**
   * The URL of an issue in `repo` that already cites `needle`, or null.
   *
   * This is the idempotency guard, and the window it closes is real: the issue
   * is created first and the report marked second, so a failure between the two
   * leaves a filed report still reading `new`. Re-running `--file` then looked
   * exactly like the first run and opened a second issue. Found by
   * code-reviewer on 2026-09-13.
   *
   * There is no id column to key on, so the key is the report id the body
   * already carries — the issue itself is the record that it was filed.
   */
  findIssue?: (
    repo: string,
    needle: string,
  ) => Promise<{ ok: true; value: string | null } | { ok: false; message: string }>;
}

export interface Result {
  code: number;
  out: string[];
  err: string[];
}

const USAGE =
  'usage: bugs [--app <id>] [--status <status|all>] [--kind <kind>]\n' +
  '            [--subject <text>] [--limit <n>]\n' +
  '            | --fix|--triaged|--wontfix|--new <id>\n' +
  '            | --file <id>';

/* One flag per status, `fixed` aliased to the word people actually type, and
   `filed` deliberately left without one.

   `filed` asserts that an issue exists in the app's tracker, and only `--file`
   is in a position to know that — a hand-set `--filed` would be a claim about
   another repository that nothing checked. It would also sit one letter from
   `--file` while doing the opposite of it: the typo would drop a report out of
   the queue having never created the issue that is supposed to replace it.
   `--status filed` still FILTERS for them, which is the half worth having.

   Deriving the rest from STATUSES means a sixth status cannot exist without the
   CLI learning its flag. */
const HAND_SETTABLE: readonly Status[] = STATUSES.filter((status) => status !== 'filed');

const MARK_FLAGS: Record<string, Status> = Object.fromEntries(
  HAND_SETTABLE.map((status) => [status === 'fixed' ? '--fix' : `--${status}`, status]),
);

type ParsedArgs =
  | {
      kind: 'list';
      app: string | null;
      status: string | null;
      limit: string | null;
      reportKind: string | null;
      subject: string | null;
    }
  | { kind: 'mark'; status: Status; id: string }
  | { kind: 'file'; id: string }
  | { kind: 'error'; message: string };

function parseArgs(argv: string[]): ParsedArgs {
  let app: string | null = null;
  let reportKind: string | null = null;
  let subject: string | null = null;
  let status: string | null = null;
  let limit: string | null = null;
  let mark: { status: Status; id: string } | null = null;

  let i = 0;
  while (i < argv.length) {
    const token = argv[i];
    if (token === undefined) break;

    if (token === '--file') {
      const value = argv[i + 1];
      if (value === undefined || value.startsWith('--')) {
        return { kind: 'error', message: `--file requires a report id\n${USAGE}` };
      }
      if (argv.length !== 2) {
        return { kind: 'error', message: `--file takes only a report id\n${USAGE}` };
      }
      return { kind: 'file', id: value };
    }

    const markStatus = MARK_FLAGS[token];
    if (markStatus !== undefined) {
      if (mark !== null) {
        return {
          kind: 'error',
          message: `only one of --fix/--triaged/--wontfix/--new at a time\n${USAGE}`,
        };
      }
      if (
        app !== null ||
        status !== null ||
        limit !== null ||
        reportKind !== null ||
        subject !== null
      ) {
        return {
          kind: 'error',
          message: `${token} cannot be combined with --app/--status/--kind/--subject/--limit\n${USAGE}`,
        };
      }
      const id = argv[i + 1];
      if (id === undefined || id.startsWith('--')) {
        return { kind: 'error', message: `${token} requires a report id\n${USAGE}` };
      }
      mark = { status: markStatus, id };
      i += 2;
      continue;
    }

    if (
      token === '--app' ||
      token === '--status' ||
      token === '--limit' ||
      token === '--kind' ||
      token === '--subject'
    ) {
      if (mark !== null) {
        return {
          kind: 'error',
          message: `${token} cannot be combined with --fix/--triaged/--wontfix/--new\n${USAGE}`,
        };
      }
      const value = argv[i + 1];
      if (value === undefined || value.startsWith('--')) {
        return { kind: 'error', message: `${token} requires a value\n${USAGE}` };
      }
      if (token === '--status' && value !== 'all' && !isStatus(value)) {
        return {
          kind: 'error',
          message: `--status must be one of ${STATUSES.join(', ')}, all\n${USAGE}`,
        };
      }
      /* Validated against KINDS rather than a hand-written list, so a fifth
         kind cannot exist without the CLI learning to filter for it — the same
         trick MARK_FLAGS uses over STATUSES. */
      if (token === '--kind' && !isKind(value)) {
        return { kind: 'error', message: `--kind must be one of ${KINDS.join(', ')}\n${USAGE}` };
      }
      if (token === '--app') app = value;
      else if (token === '--status') status = value;
      else if (token === '--kind') reportKind = value;
      /* Not validated against a list, unlike --kind: a subject is a place name
         somebody typed, so there is no set of valid ones to check against. The
         Worker caps its length; anything else it matches or it does not. */
      else if (token === '--subject') subject = value;
      else limit = value;
      i += 2;
      continue;
    }

    return { kind: 'error', message: `unknown flag ${token}\n${USAGE}` };
  }

  if (mark !== null) return { kind: 'mark', status: mark.status, id: mark.id };
  return { kind: 'list', app, status, limit, reportKind, subject };
}

async function safeErrorMessage(response: Response): Promise<string | null> {
  try {
    const data = (await response.json()) as { error?: unknown };
    return typeof data.error === 'string' ? data.error : null;
  } catch {
    return null;
  }
}

type Outcome<T> = { ok: true; value: T } | { ok: false; message: string };

async function request(deps: Deps, path: string, init: RequestInit): Promise<Outcome<Response>> {
  let response: Response;
  try {
    response = await deps.fetch(`${deps.endpoint}${path}`, init);
  } catch {
    return {
      ok: false,
      message: `could not reach ${deps.endpoint} — is \`wrangler dev\` running?`,
    };
  }

  // The message never includes the token or anything echoed from the server
  // body on this branch — 401 always gets the same fixed sentence, whatever
  // the response actually said.
  if (response.status === 401) {
    return {
      ok: false,
      message: 'the token was refused — FEEDBACK_TOKEN must match the deployed secret',
    };
  }

  return { ok: true, value: response };
}

async function fetchList(
  deps: Deps,
  app: string | null,
  status: string | null,
  limit: string | null,
  reportKind: string | null,
  subject: string | null,
): Promise<Outcome<Report[]>> {
  const params = new URLSearchParams();
  if (app !== null) params.set('app', app);
  if (status !== null) params.set('status', status);
  if (reportKind !== null) params.set('kind', reportKind);
  if (subject !== null) params.set('subject', subject);
  if (limit !== null) params.set('limit', limit);
  const qs = params.toString();

  const outcome = await request(deps, `/reports${qs ? `?${qs}` : ''}`, {
    headers: { Authorization: `Bearer ${deps.token}` },
  });
  if (!outcome.ok) return outcome;
  const response = outcome.value;

  if (response.status === 400) {
    const message = await safeErrorMessage(response);
    return { ok: false, message: message ?? 'request refused (400)' };
  }
  if (response.status !== 200) {
    return { ok: false, message: `unexpected response from ${deps.endpoint} (${response.status})` };
  }

  const data = (await response.json()) as { reports: Report[] };
  return { ok: true, value: data.reports };
}

async function fetchOne(deps: Deps, id: string): Promise<Outcome<Report>> {
  const outcome = await request(deps, `/reports/${encodeURIComponent(id)}`, {
    headers: { Authorization: `Bearer ${deps.token}` },
  });
  if (!outcome.ok) return outcome;
  const response = outcome.value;

  if (response.status === 404) return { ok: false, message: `unknown report ${id}` };
  if (response.status !== 200) {
    return { ok: false, message: `unexpected response from ${deps.endpoint} (${response.status})` };
  }

  const data = (await response.json()) as { report: Report };
  return { ok: true, value: data.report };
}

async function fetchMark(deps: Deps, id: string, status: Status): Promise<Outcome<Report>> {
  const outcome = await request(deps, `/reports/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: { Authorization: `Bearer ${deps.token}`, 'content-type': 'application/json' },
    body: JSON.stringify({ status }),
  });
  if (!outcome.ok) return outcome;
  const response = outcome.value;

  if (response.status === 404) return { ok: false, message: `unknown report ${id}` };
  if (response.status === 400) {
    const message = await safeErrorMessage(response);
    return { ok: false, message: message ?? 'request refused (400)' };
  }
  if (response.status !== 200) {
    return { ok: false, message: `unexpected response from ${deps.endpoint} (${response.status})` };
  }

  const data = (await response.json()) as { report: Report };
  return { ok: true, value: data.report };
}

// --- rendering ---

/**
 * Strip anything that can move the cursor or repaint the terminal.
 *
 * Report text is written by whoever tapped the button. This process emits real
 * ANSI escapes of its own (see `dim`), so a body containing `\x1b[` sequences
 * was being replayed straight into the operator's terminal — it could hide
 * lines, overwrite the report above it, or fake a status. Pre-existing, found
 * while adding `subject`, and worth fixing here because `subject` renders on
 * the HEADER line, which is scanned rather than read.
 *
 * Stripped on the way OUT, never on the way in: the database stores what the
 * person actually typed. This is a rendering concern.
 */
function safe(text: string): string {
  return text.replace(/[\p{Cc}\p{Cf}]/gu, ' ');
}

function dim(text: string, color: boolean): string {
  return color ? `[2m${text}[0m` : text;
}

function pathAndQuery(pageUrl: string): string {
  try {
    const url = new URL(pageUrl);
    return url.pathname + url.search;
  } catch {
    return pageUrl;
  }
}

/**
 * A ~10-line matcher, not a user-agent parser. Its failure mode is cosmetic —
 * an unrecognised string prints as-is — which is the only reason it is allowed
 * to be this approximate.
 */
function summarizeUserAgent(ua: string): string {
  const platform = ua.includes('iPhone')
    ? 'iPhone'
    : ua.includes('iPad')
      ? 'iPad'
      : ua.includes('Android')
        ? 'Android'
        : ua.includes('Macintosh')
          ? 'Mac'
          : ua.includes('Windows')
            ? 'Windows'
            : ua.includes('Linux')
              ? 'Linux'
              : null;

  const browser = ua.includes('Edg/')
    ? 'Edge'
    : ua.includes('Firefox/')
      ? 'Firefox'
      : ua.includes('Chrome/')
        ? 'Chrome'
        : ua.includes('Safari/')
          ? 'Safari'
          : null;

  if (platform !== null && browser !== null) return `${platform} ${browser}`;
  return platform ?? browser ?? ua;
}

function identityLine(report: Report): string {
  const who = report.email ?? '(anonymous)';
  return report.pageUrl === null ? who : `${who} · ${pathAndQuery(report.pageUrl)}`;
}

/** null when there is nothing to show — omitted entirely, never a bare separator. */
function metaLine(report: Report): string | null {
  const parts: string[] = [];
  if (report.viewport !== null) parts.push(report.viewport);
  if (report.buildId !== null) parts.push(`build ${report.buildId}`);
  if (report.userAgent !== null) parts.push(summarizeUserAgent(report.userAgent));
  return parts.length === 0 ? null : parts.join(' · ');
}

function formatAge(createdAt: number, now: number): string {
  const diff = Math.max(0, now - createdAt);
  const minute = 60_000;
  const hour = 3_600_000;
  const day = 86_400_000;
  const week = 7 * day;

  if (diff < hour) return `${Math.max(1, Math.floor(diff / minute))}m ago`;
  if (diff < day) return `${Math.floor(diff / hour)}h ago`;
  if (diff < 2 * day) return 'yesterday';
  if (diff < week) return `${Math.floor(diff / day)}d ago`;
  return new Date(createdAt).toISOString().slice(0, 10);
}

function wrapBody(body: string, width: number): string[] {
  const lines: string[] = [];
  for (const paragraph of body.split('\n')) {
    if (paragraph === '') {
      lines.push('');
      continue;
    }
    let line = '';
    for (const word of paragraph.split(' ')) {
      const candidate = line === '' ? word : `${line} ${word}`;
      if (candidate.length <= width) {
        line = candidate;
      } else {
        if (line !== '') lines.push(line);
        line = word;
      }
    }
    lines.push(line);
  }
  return lines;
}

function renderReport(report: Report, deps: Deps): string[] {
  const lines: string[] = [];
  lines.push(
    `${report.id}  ${report.status}  ${report.kind}  ${report.app}  ` +
      `${formatAge(report.createdAt, deps.now)}`,
  );
  if (report.subject !== null) lines.push(`  ${dim(`about ${safe(report.subject)}`, deps.color)}`);
  /* Every one of these carries reporter-controlled text: `email` is
     self-reported and spoofable, `pageUrl` and `userAgent` are client-sent.
     Stripping at the point of render covers all of them rather than leaving
     one line unprotected — a partial fix here is no fix. */
  lines.push(`  ${dim(safe(identityLine(report)), deps.color)}`);
  const meta = metaLine(report);
  if (meta !== null) lines.push(`  ${dim(safe(meta), deps.color)}`);
  lines.push('');
  const width = Math.max(20, Math.min(deps.columns ?? 80, 80) - 2);
  for (const line of wrapBody(safe(report.body), width)) lines.push(line === '' ? '' : `  ${line}`);
  return lines;
}

function countLabel(status: string | null, count: number): string {
  if (status === 'all') return count === 0 ? 'no reports' : `${count} reports`;
  const noun = status ?? 'open';
  return count === 0 ? `nothing ${noun}` : `${count} ${noun}`;
}

/** One registry row, as `GET /apps` returns it. */
interface AppEntry {
  id: string;
  origin: string;
  repo: string | null;
  disabled: boolean;
}

async function fetchApps(deps: Deps): Promise<Outcome<AppEntry[]>> {
  const outcome = await request(deps, '/apps', {
    headers: { Authorization: `Bearer ${deps.token}` },
  });
  if (!outcome.ok) return outcome;
  const response = outcome.value;
  if (response.status !== 200) {
    return {
      ok: false,
      message: `the registry could not be read from ${deps.endpoint} (${response.status})`,
    };
  }
  try {
    const data = (await response.json()) as { apps?: AppEntry[] };
    return { ok: true, value: data.apps ?? [] };
  } catch {
    return { ok: false, message: 'the registry came back as something other than JSON' };
  }
}

/**
 * Turn one report into an issue in the repository that owns its app.
 *
 * Routed through the registry rather than a rule in this file. There are two
 * travel apps filing into two different repositories, and anything that names
 * one of them is wrong the day the other gets a report — so the mapping is a
 * column, and an app without one is told to set it rather than guessed at.
 *
 * The issue is NOT created here. This builds it and hands it back; the shell
 * spawns `gh`, because everything in this file has to stay runnable inside
 * workerd, where `test/bugs.test.ts` drives it against the real Worker.
 */
async function fileReport(deps: Deps, id: string): Promise<Result> {
  const found = await fetchOne(deps, id);
  if (!found.ok) return { code: 1, out: [], err: [found.message] };
  const report = found.value;

  const apps = await fetchApps(deps);
  if (!apps.ok) return { code: 1, out: [], err: [apps.message] };

  const app = apps.value.find((entry) => entry.id === report.app);
  if (app === undefined) {
    return { code: 1, out: [], err: [`${report.app} is not in the registry`] };
  }
  if (app.repo === null) {
    return {
      code: 1,
      out: [],
      err: [
        `${report.app} has no repository registered, so there is nowhere to file this.`,
        `Set one:  npm run register -- --set-repo ${report.app} <owner/name> --remote`,
      ],
    };
  }

  if (deps.createIssue === undefined) {
    return { code: 1, out: [], err: ['filing is not available in this environment'] };
  }

  /* Asked before anything is created. A search that ERRORS stops the run rather
     than falling through to create — the opposite of the rate limiter's
     asymmetry in the Worker, and for the opposite reason: there the cost of
     failing closed is somebody's lost sentence, here the cost of failing open is
     a duplicate issue in a repository I have to go and clean up. */
  if (deps.findIssue !== undefined) {
    const existing = await deps.findIssue(app.repo, report.id.slice(0, 8));
    if (!existing.ok) {
      return {
        code: 1,
        out: [],
        err: [`could not check whether this was already filed: ${existing.message}`],
      };
    }
    if (existing.value !== null) {
      // Already filed, and the mark is re-applied: this is exactly the state a
      // half-finished earlier run leaves behind, and finishing it is the point.
      const marked = await fetchMark(deps, id, 'filed');
      const out = [`already filed into ${app.repo}`, existing.value];
      if (!marked.ok) return { code: 1, out, err: [marked.message] };
      out.push('', 'marked filed');
      return { code: 0, out, err: [] };
    }
  }

  const created = await deps.createIssue({
    repo: app.repo,
    title: issueTitle(report),
    body: issueBody(report),
  });
  if (!created.ok) return { code: 1, out: [], err: [created.message] };

  /* `filed`, which is neither `triaged` nor `fixed`. The report has been routed
     and the work is another tracker's now, so it leaves this queue — but calling
     it fixed would claim the work is done on the site, which is a different and
     later thing. `triaged` is what this used to set, and it left the report in
     the open queue forever: routing it changed nothing that anybody could see.
     See DECISIONS.md, 2026-09-17. */
  const marked = await fetchMark(deps, id, 'filed');
  if (!marked.ok) {
    return {
      code: 1,
      out: [`filed: ${created.value}`],
      err: [`the issue was created but the report could not be marked filed: ${marked.message}`],
    };
  }

  return {
    code: 0,
    out: [`filed ${id.slice(0, 8)} into ${app.repo}`, created.value, '', 'marked filed'],
    err: [],
  };
}

/**
 * The issue title. Subject first when there is one, because triage scans a list
 * of titles and "Exampleland" tells you more than the first words of a sentence do.
 */
export function issueTitle(report: Report): string {
  const lead = report.subject !== null ? `${report.subject}: ` : '';
  const first = report.body.split('\n')[0]?.trim() ?? '';
  const trimmed = first.length > 110 ? `${first.slice(0, 107)}...` : first;
  return `${lead}${trimmed}`;
}

/**
 * The issue body — the report, quoted, plus where it came from.
 *
 * The reporter's email, the page URL and the user agent are deliberately LEFT
 * OUT. This text crosses into another repository, and an address given to this
 * service was not given to that one. The report id is enough to find the rest
 * with `npm run bugs`, which is behind the token where it belongs.
 */
export function issueBody(report: Report): string {
  const quoted = report.body
    .split('\n')
    .map((line) => (line.trim() === '' ? '>' : `> ${line}`))
    .join('\n');

  return [
    `Came in through the feedback button on \`${report.app}\`.`,
    '',
    quoted,
    '',
    '---',
    `Report \`${report.id.slice(0, 8)}\`${report.subject === null ? '' : `, about ${report.subject}`}.`,
    'Read it in full with `npm run bugs` in the feedback repo.',
  ].join('\n');
}

export async function run(argv: string[], deps: Deps): Promise<Result> {
  const parsed = parseArgs(argv);
  if (parsed.kind === 'error') return { code: 1, out: [], err: [parsed.message] };

  if (parsed.kind === 'file') return fileReport(deps, parsed.id);

  if (parsed.kind === 'mark') {
    const outcome = await fetchMark(deps, parsed.id, parsed.status);
    if (!outcome.ok) return { code: 1, out: [], err: [outcome.message] };
    const out = renderReport(outcome.value, deps);
    out.push('', `marked ${parsed.status}`);
    return { code: 0, out, err: [] };
  }

  const outcome = await fetchList(
    deps,
    parsed.app,
    parsed.status,
    parsed.limit,
    parsed.reportKind,
    parsed.subject,
  );
  if (!outcome.ok) return { code: 1, out: [], err: [outcome.message] };

  const reports = outcome.value;
  const out = [`feedback · ${countLabel(parsed.status, reports.length)} · ${deps.endpoint}`];
  for (const report of reports) out.push('', ...renderReport(report, deps));
  return { code: 0, out, err: [] };
}

/**
 * `.dev.vars` is `KEY=value` per line — the format `wrangler dev` itself
 * reads. Comments and blank lines are skipped; quotes around a value are
 * stripped so `FEEDBACK_TOKEN="abc"` and `FEEDBACK_TOKEN=abc` mean the same
 * thing. Only the parsing is tested here — the file read lives in the shell.
 */
export function parseDevVars(text: string): Record<string, string> {
  const result: Record<string, string> = {};
  for (const rawLine of text.split('\n')) {
    const line = rawLine.trim();
    if (line === '' || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq === -1) continue;
    const key = line.slice(0, eq).trim();
    if (key === '') continue;
    let value = line.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"') && value.length >= 2) ||
      (value.startsWith("'") && value.endsWith("'") && value.length >= 2)
    ) {
      value = value.slice(1, -1);
    }
    result[key] = value;
  }
  return result;
}

/** Zero-config against `wrangler dev`; no hostname of mine belongs in this repo. */
export const DEFAULT_ENDPOINT = 'http://localhost:8787';

/**
 * `process.env` always wins over `.dev.vars`, so `FEEDBACK_URL=… npm run bugs`
 * is a prefix on the command, not an edit to a file. Pulled out of the shell so
 * the precedence itself — not just the file parsing — is under test.
 */
export function resolveConfig(
  processEnv: Record<string, string | undefined>,
  devVars: Record<string, string>,
): { token: string | undefined; endpoint: string } {
  return {
    token: processEnv['FEEDBACK_TOKEN'] ?? devVars['FEEDBACK_TOKEN'],
    endpoint: processEnv['FEEDBACK_URL'] ?? devVars['FEEDBACK_URL'] ?? DEFAULT_ENDPOINT,
  };
}
