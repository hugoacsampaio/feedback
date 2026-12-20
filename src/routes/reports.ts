/**
 * `GET /reports`, `GET /reports/summary` and `PATCH /reports/:id` — the triage
 * side. All three are behind the bearer token; §Privacy says there is no public
 * read path, ever.
 *
 * The first two differ in what they are allowed to know. `GET /reports` returns
 * what people wrote and is for a human at a terminal; `GET /reports/summary`
 * returns counts and is for the alert channel, which must never hold anyone's
 * words. Keeping them apart is what lets a poller run somewhere I do not
 * control the logs of.
 */

import { isValidAppId, listApps } from '../lib/apps.ts';
import { verifyToken } from '../lib/auth.ts';
import { fail, json } from '../lib/http.ts';
import {
  isStatus,
  OPEN_STATUSES,
  STATUSES,
  KINDS,
  isKind,
  REPORT_COLUMNS,
  toReport,
  type ReportRow,
  type Status,
} from '../lib/schema.ts';

const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 200;

export async function listReports(request: Request, env: Env): Promise<Response> {
  if (!(await verifyToken(request, env.FEEDBACK_TOKEN))) return fail(401, 'unauthorized');

  const params = new URL(request.url).searchParams;

  const conditions: string[] = [];
  const values: (string | number)[] = [];

  const app = params.get('app');
  if (app !== null) {
    // Authed callers get a real error rather than a silently empty list: this
    // is my own CLI, and "no reports" when I have typo'd the app id would send
    // me looking in the wrong place.
    if (!isValidAppId(app)) return fail(400, 'app is not a valid app id');
    conditions.push('app_id = ?');
    values.push(app);
  }

  const status = params.get('status');
  if (status === null) {
    // The default is the work queue — what is still open. An archive of
    // everything ever fixed is a different question, and `?status=all` asks it.
    conditions.push(`status IN (${OPEN_STATUSES.map(() => '?').join(', ')})`);
    values.push(...OPEN_STATUSES);
  } else if (status !== 'all') {
    if (!isStatus(status)) return fail(400, `status is not one of ${STATUSES.join(', ')}, all`);
    conditions.push('status = ?');
    values.push(status);
  }

  /* `?kind=` filters what a report IS; `?status=` filters what triage has done
     with it. They compose — `?kind=recommend&status=all` is "every
     recommendation ever", which is a different question from the default work
     queue. No default: unlike status, there is no "open" subset of kinds, and
     hiding some by default would mean a whole category of message quietly
     never being read. */
  const kind = params.get('kind');
  if (kind !== null) {
    if (!isKind(kind)) return fail(400, `kind is not one of ${KINDS.join(', ')}`);
    conditions.push('kind = ?');
    values.push(kind);
  }

  /* `?subject=` is the question the `reports_by_kind` index was built for and
     that nothing could ask until now: "what did people recommend in Exampleland".
     Substring and case-insensitive, because a subject is typed by hand and
     "Exampleland", "exampleland" and "Exampleland, Examplia" are one place. Exact match would be
     precise and useless. */
  const subject = params.get('subject');
  if (subject !== null) {
    const needle = subject.trim();
    if (needle === '') return fail(400, 'subject is empty');
    if (new TextEncoder().encode(needle).byteLength > SUBJECT_LIMIT) {
      return fail(400, 'subject is too long');
    }
    conditions.push("subject LIKE ? ESCAPE '\\'");
    values.push(`%${escapeLike(needle)}%`);
  }

  const limit = parseLimit(params.get('limit'));
  if (limit === null) return fail(400, 'limit must be a positive whole number');
  values.push(limit);

  const where = conditions.length === 0 ? '' : `WHERE ${conditions.join(' AND ')}`;
  const rows = await env.DB.prepare(
    `SELECT ${REPORT_COLUMNS} FROM reports ${where} ORDER BY created_at DESC, id DESC LIMIT ?`,
  )
    .bind(...values)
    .all<ReportRow>();

  return json(200, { reports: rows.results.map(toReport) });
}

/** Matches `LIMITS.subject` in schema.ts — the cap the column is written under. */
const SUBJECT_LIMIT = 200;

/**
 * `%` and `_` are wildcards inside LIKE, and a subject is user text that may
 * contain either. Unescaped, a search for `100%` would match every row rather
 * than the ones that say it — wrong answers rather than an error, which is the
 * kind that goes unnoticed. The backslash is escaped first; doing it last would
 * escape the backslashes this function just added.
 */
function escapeLike(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/[%_]/g, (c) => `\\${c}`);
}

/**
 * Absent is the default; anything above the cap is capped rather than refused,
 * because `--limit 1000` means "lots" and refusing it helps nobody. Anything
 * that is not a number at all is a mistake worth reporting.
 */
function parseLimit(raw: string | null): number | null {
  if (raw === null) return DEFAULT_LIMIT;
  if (!/^[0-9]+$/.test(raw)) return null;
  const value = Number(raw);
  if (value < 1) return null;
  return Math.min(value, MAX_LIMIT);
}

/**
 * `GET /reports/:id` — one report.
 *
 * Added so `npm run bugs --file` can read a report before turning it into an
 * issue. The alternative was marking it to the status it already held and
 * reading the row PATCH returns, which changes `updated_at` and is a write
 * wearing a read's clothes.
 */
export async function getReport(request: Request, env: Env, id: string): Promise<Response> {
  if (!(await verifyToken(request, env.FEEDBACK_TOKEN))) return fail(401, 'unauthorized');

  const row = await env.DB.prepare(`SELECT ${REPORT_COLUMNS} FROM reports WHERE id = ?`)
    .bind(id)
    .first<ReportRow>();

  if (row === null) return fail(404, 'unknown report');
  return json(200, { report: toReport(row) });
}

export async function patchReport(request: Request, env: Env, id: string): Promise<Response> {
  if (!(await verifyToken(request, env.FEEDBACK_TOKEN))) return fail(401, 'unauthorized');

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return fail(400, 'expected JSON');
  }

  const status: unknown =
    typeof payload === 'object' && payload !== null && !Array.isArray(payload)
      ? (payload as Record<string, unknown>)['status']
      : undefined;

  /* Built from STATUSES rather than typed out. Both of these messages listed
     four statuses by hand and went stale the day a fifth was added — they named
     a set of valid values that no longer matched the set actually accepted. */
  if (!isStatus(status)) return fail(400, `status must be one of ${STATUSES.join(', ')}`);

  // One statement, so there is no window between deciding the row exists and
  // changing it, and the returned row is the row as it now stands rather than
  // as this handler assumes it to be.
  const row = await env.DB.prepare(
    `UPDATE reports SET status = ?, updated_at = ? WHERE id = ? RETURNING ${REPORT_COLUMNS}`,
  )
    .bind(status satisfies Status, Date.now(), id)
    .first<ReportRow>();

  if (row === null) return fail(404, 'unknown report');
  return json(200, { report: toReport(row) });
}

/**
 * `GET /reports/summary` — how much is waiting, and nothing about what it says.
 *
 * This exists so the alert channel never has to hold anyone's words. The
 * notifier polls this, not `GET /reports`: `GET /reports` returns bodies, page
 * URLs and reporter emails, and a poller that fetches those has pulled PII into
 * a runner whose logs outlive the run. Here there is nothing to leak — every
 * field below is an app id, a closed enum, a count, or a timestamp. That is an
 * invariant rather than a habit, and `test/summary.test.ts` asserts it by
 * filing a report with a distinctive body and proving the string appears
 * nowhere in the response.
 *
 * Authed like the other two read routes. §Privacy says no public read path, and
 * "it is only counts" is not an exemption: counts per app, polled over time,
 * describe how much somebody uses a thing and when they were unhappy with it.
 *
 * Open statuses only. This answers "what is waiting for me", so a report marked
 * fixed leaves the number and the alert can go quiet. `GET /reports?status=all`
 * remains the archive question.
 */
export async function summariseReports(request: Request, env: Env): Promise<Response> {
  if (!(await verifyToken(request, env.FEEDBACK_TOKEN))) return fail(401, 'unauthorized');

  const rows = await env.DB.prepare(
    `SELECT app_id, kind, status, COUNT(*) AS count, MIN(created_at) AS oldest
       FROM reports
      WHERE status IN (${OPEN_STATUSES.map(() => '?').join(', ')})
      GROUP BY app_id, kind, status
      ORDER BY app_id ASC, kind ASC, status ASC`,
  )
    .bind(...OPEN_STATUSES)
    .all<SummaryRow>();

  return json(200, {
    // The reader's clock is not this Worker's clock, and "oldest 3 days" is
    // computed from the difference. Sending the server's `now` means the two
    // are measured against the same one.
    generatedAt: Date.now(),
    groups: rows.results.map((row) => ({
      app: row.app_id,
      // Same fallback as `toReport`: a row predating the kind column reads as
      // the thing this service was built for rather than vanishing from a count.
      kind: isKind(row.kind) ? row.kind : 'bug',
      status: row.status as Status,
      count: row.count,
      oldestCreatedAt: row.oldest,
    })),
  });
}

interface SummaryRow {
  app_id: string;
  kind: string;
  status: string;
  count: number;
  oldest: number;
}

/**
 * `GET /apps` — the registry, so triage can find where an app's work is tracked.
 *
 * Two travel apps file into two different repositories, and `npm run bugs`
 * cannot route a report to the right one by guessing. The mapping is registry
 * data; this is how the CLI reads it.
 *
 * Authed, and disabled apps are included. That is the difference between this
 * and `lookupActiveApp`, which hides both unknown and disabled behind one 404
 * so `POST /report` cannot be used to enumerate ids. Here the caller already
 * holds the token and is the person who disabled the row.
 *
 * Carries no report data at all — this is the registry, not the reports.
 */
export async function listAppsRoute(request: Request, env: Env): Promise<Response> {
  if (!(await verifyToken(request, env.FEEDBACK_TOKEN))) return fail(401, 'unauthorized');
  return json(200, { apps: await listApps(env.DB) });
}
