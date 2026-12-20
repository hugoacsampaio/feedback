/**
 * The shape of a report, and the parser that will not let anything else in.
 *
 * Hand-rolled rather than `zod`: this validates seven fields of one object, the
 * rules are all "a string, not too long", and a schema library would be a
 * runtime dependency in a Worker that has none. CLAUDE.md asks for a reason
 * that survives being written down; "it is eleven lines of checks" is that
 * reason.
 */

/**
 * What triage has done with a report.
 *
 * `filed` means an issue exists for it in the app's OWN tracker. It is its own
 * status because neither neighbour was true: `triaged` kept the report in the
 * open queue forever (it printed at every session start for days after
 * being routed, and held the alert issue open), and `fixed` would claim the
 * work was done when it had only been moved somewhere else.
 *
 * The SQLite CHECK in `0004_filed_status.sql` is the other half of this list
 * and the two must agree; `test/report.test.ts` runs against real D1, so a
 * value one accepts and the other rejects fails there rather than in
 * production.
 */
export const STATUSES = ['new', 'triaged', 'filed', 'fixed', 'wontfix'] as const;

export type Status = (typeof STATUSES)[number];

export function isStatus(value: unknown): value is Status {
  return typeof value === 'string' && (STATUSES as readonly string[]).includes(value);
}

/**
 * What a report IS, as opposed to what triage has done with it (`status`).
 *
 * A closed enum validated in THREE places that must agree: the SQLite CHECK in
 * `0002_kind.sql`, `isKind()` here, and the embed's own list. `test/report.test.ts`
 * runs against real D1, so a value one accepts and another rejects fails there
 * rather than in production.
 *
 * `bug` is first and is the default. example-app's embed is already deployed
 * and sends no `kind`; it means the thing this service was built for, and must
 * keep working without being touched.
 */
export const KINDS = ['bug', 'recommend', 'praise', 'complaint'] as const;

export type Kind = (typeof KINDS)[number];

export function isKind(value: unknown): value is Kind {
  return typeof value === 'string' && (KINDS as readonly string[]).includes(value);
}

/**
 * The kinds that interrupt, as opposed to the kinds that accumulate.
 *
 * Two lanes, chosen 2026-09-13: a broken app gets worse while it waits, and a
 * recommendation somebody liked does not. One alert channel for both ends the same
 * way every time — the tips outnumber the defects, you stop reading, and the
 * defect is buried in the noise it arrives with.
 *
 * Written as the SMALL list rather than the large one on purpose. A fifth kind
 * added to `KINDS` lands in the calm lane by default, which is the safe
 * direction to fail: a new category of message that should have interrupted is
 * a late reply, while one that should not have is the thing that breaks the
 * channel for everything else.
 */
export const URGENT_KINDS: readonly Kind[] = ['bug'];

export function isUrgent(kind: Kind): boolean {
  return URGENT_KINDS.includes(kind);
}

/**
 * The statuses `GET /reports` shows by default: a work queue, not an archive.
 *
 * `filed` is deliberately absent. A report whose issue is open in another
 * repository is that repository's work, and counting it here asks twice for one
 * thing — which is exactly what kept the alert issue open and the nag printing
 * after the 2026-09-13 filings. `triaged` stays: it means somebody looked and
 * the work is still this queue's.
 */
export const OPEN_STATUSES: readonly Status[] = ['new', 'triaged'];

/**
 * Byte caps, not character caps. What the database stores is UTF-8, so an emoji
 * is four bytes here as it is there; measuring in `.length` would let a report
 * of emoji through at four times the size it claims to be.
 */
const LIMITS = {
  body: 4096,
  /* Short on purpose. `subject` is a place or region name that triage scans in
     a list, not a second body — anything longer is prose that belongs in the
     body where it will actually be read. */
  subject: 200,
  email: 320,
  pageUrl: 2048,
  userAgent: 512,
  viewport: 32,
  buildId: 64,
} as const;

/**
 * The `Content-Length` a report may declare before it is refused unread.
 * Deliberately looser than the sum of the field caps: JSON escaping inflates
 * (a body of nothing but quotes doubles), and this guard exists to stop
 * somebody streaming a gigabyte at us, not to enforce the field limits. Those
 * are enforced below, on the parsed values, where the numbers mean something.
 */
export const MAX_PAYLOAD_BYTES = 16_384;

export interface ReportInput {
  app: string;
  kind: Kind;
  body: string;
  subject: string | null;
  email: string | null;
  pageUrl: string | null;
  userAgent: string | null;
  viewport: string | null;
  buildId: string | null;
}

export type ParseResult = { ok: true; report: ReportInput } | { ok: false; error: string };

const encoder = new TextEncoder();

function byteLength(value: string): number {
  return encoder.encode(value).byteLength;
}

/**
 * An optional string field. Absent, null and empty all mean the same thing —
 * the column is NULL. That matters more than it looks: an embed that sends
 * `email: undefined` through `JSON.stringify` drops the key, and one that sends
 * a missing value some other way must not end up storing the string
 * "undefined" as somebody's address.
 */
function optional(
  value: unknown,
  max: number,
  field: string,
): { ok: true; value: string | null } | { ok: false; error: string } {
  if (value === undefined || value === null || value === '') return { ok: true, value: null };
  if (typeof value !== 'string') return { ok: false, error: `${field} must be a string` };
  const trimmed = value.trim();
  if (trimmed === '') return { ok: true, value: null };
  if (byteLength(trimmed) > max) return { ok: false, error: `${field} is too long` };
  return { ok: true, value: trimmed };
}

/**
 * Over-long input is rejected, never truncated. Silently storing the first 4 KB
 * of what somebody wrote and reporting success is worse than telling them it
 * did not fit: they would never know the end of their sentence was gone, and I
 * would triage half a thought.
 */
export function parseReport(value: unknown): ParseResult {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return { ok: false, error: 'expected a JSON object' };
  }

  // Unknown keys are dropped rather than stored: everything below is read by
  // name, so a payload with an extra field is accepted and the field is not.
  const input = value as Record<string, unknown>;

  if (typeof input['app'] !== 'string' || input['app'] === '') {
    return { ok: false, error: 'app is required' };
  }

  if (typeof input['body'] !== 'string' || input['body'].trim() === '') {
    return { ok: false, error: 'body is required' };
  }
  const body = input['body'].trim();
  if (byteLength(body) > LIMITS.body) {
    return { ok: false, error: 'body is too long' };
  }

  /* Optional, defaulting to 'bug' — that default is the compatibility hinge
     for every embed already in the wild. An UNKNOWN kind is a 400 rather than
     being coerced to the default: silently filing somebody's recommendation as
     a bug is the same class of mistake as truncating their text. */
  const rawKind = input['kind'];
  if (rawKind !== undefined && rawKind !== null && !isKind(rawKind)) {
    return { ok: false, error: `kind must be one of ${KINDS.join(', ')}` };
  }
  const kind: Kind = isKind(rawKind) ? rawKind : 'bug';

  const subject = optional(input['subject'], LIMITS.subject, 'subject');
  if (!subject.ok) return subject;

  const email = optional(input['email'], LIMITS.email, 'email');
  if (!email.ok) return email;
  const pageUrl = optional(input['pageUrl'], LIMITS.pageUrl, 'pageUrl');
  if (!pageUrl.ok) return pageUrl;
  const userAgent = optional(input['userAgent'], LIMITS.userAgent, 'userAgent');
  if (!userAgent.ok) return userAgent;
  const viewport = optional(input['viewport'], LIMITS.viewport, 'viewport');
  if (!viewport.ok) return viewport;
  const buildId = optional(input['buildId'], LIMITS.buildId, 'buildId');
  if (!buildId.ok) return buildId;

  return {
    ok: true,
    report: {
      app: input['app'],
      kind,
      body,
      subject: subject.value,
      email: email.value,
      pageUrl: pageUrl.value,
      userAgent: userAgent.value,
      viewport: viewport.value,
      buildId: buildId.value,
    },
  };
}

/** A stored report, as `GET /reports` and `PATCH /reports/:id` return it. */
export interface Report {
  id: string;
  app: string;
  kind: Kind;
  body: string;
  subject: string | null;
  email: string | null;
  pageUrl: string | null;
  userAgent: string | null;
  viewport: string | null;
  buildId: string | null;
  status: Status;
  createdAt: number;
  updatedAt: number;
}

export interface ReportRow {
  id: string;
  app_id: string;
  kind: string;
  body: string;
  subject: string | null;
  email: string | null;
  page_url: string | null;
  user_agent: string | null;
  viewport: string | null;
  build_id: string | null;
  status: string;
  created_at: number;
  updated_at: number;
}

/** The columns `toReport` needs, in one place, so a query cannot forget one. */
export const REPORT_COLUMNS =
  'id, app_id, kind, body, subject, email, page_url, user_agent, viewport, build_id, status, created_at, updated_at';

export function toReport(row: ReportRow): Report {
  return {
    id: row.id,
    app: row.app_id,
    kind: isKind(row.kind) ? row.kind : 'bug',
    body: row.body,
    subject: row.subject,
    email: row.email,
    pageUrl: row.page_url,
    userAgent: row.user_agent,
    viewport: row.viewport,
    buildId: row.build_id,
    // The column has a CHECK constraint listing exactly the STATUSES above, so
    // a row that is not one of them cannot exist to be read. Said that way
    // rather than by counting them: this comment read "these four" until a
    // fifth was added, at which point it described a constraint nobody had.
    status: row.status as Status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}
