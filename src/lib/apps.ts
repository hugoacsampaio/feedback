/**
 * The app registry — the whole of the abuse gate on `POST /report`.
 *
 * A report is accepted only when its `data-app` names a registered, enabled app
 * *and* the request's `Origin` matches the one registered for it. DECISIONS.md
 * (2026-08-20) records why this replaced the per-app key the brief asked for,
 * and states the honest limit: `Origin` is a request header, so this stops the
 * embed being pointed here from another site, not somebody with `curl`.
 */

export interface App {
  id: string;
  /** Canonical origin, as stored. Compare with `originAllows`, never with `===`. */
  origin: string;
  /**
   * `owner/name` where this app's work is tracked, or null when none is
   * registered. Null is a first-class case: an app can collect feedback long
   * before anybody decides where its issues live.
   */
  repo: string | null;
  createdAt: number;
}

interface AppRow {
  id: string;
  origin: string;
  repo: string | null;
  created_at: number;
}

/**
 * App ids travel in a `<script data-app>` attribute on pages this service does
 * not control, and end up in a CLI filter and a SQL parameter. Keeping them to
 * a slug means there is no case where quoting is the only thing saving us.
 */
const APP_ID = /^[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?$/;

export function isValidAppId(value: unknown): value is string {
  return typeof value === 'string' && APP_ID.test(value);
}

/**
 * Where an app's work is tracked, as `owner/name`.
 *
 * There are two travel apps and they file into different repositories, so this
 * is registry data rather than a branch in a script — a rule that names one of
 * them is wrong the day the other gets a report.
 *
 * Deliberately NOT a URL. A repository reference goes straight into a
 * `gh issue create --repo` argument, and the narrowest thing that can express
 * "owner/name" is the thing least able to express anything else. Each half uses
 * GitHub's own rules: letters, digits, hyphens for an owner; those plus dot and
 * underscore for a name. No slashes beyond the one, so it cannot grow a path.
 */
const APP_REPO = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})\/[A-Za-z0-9._-]{1,100}$/;

export function isValidAppRepo(value: unknown): value is string {
  if (typeof value !== 'string' || !APP_REPO.test(value)) return false;
  // `..` would be a path traversal anywhere this string is used as a segment,
  // and GitHub does not allow a repository called that in any case.
  return value !== '.' && !value.split('/')[1]?.includes('..');
}

/**
 * Canonical form of an origin: scheme, host and non-default port, lowercased,
 * no trailing slash — which is exactly what a browser puts in `Origin`.
 * Returns null for anything that is not one, so callers fail closed.
 */
export function normalizeOrigin(value: string | null | undefined): string | null {
  if (typeof value !== 'string' || value === '') return null;

  // `Origin: null` is a real header value, not a missing one — sandboxed iframes
  // and file:// pages send it. No special case is needed: `new URL('null')`
  // throws, so it falls into the catch below. There was an explicit branch here
  // and it was removed, because deleting it broke no test — it could not, since
  // nothing reaches it.
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }

  // http stays allowed so an app can be developed against localhost. Which
  // origins are acceptable is the registry's decision, not this function's.
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;

  // A URL with a path is not an origin. Accepting one would let a registry row
  // of "https://app.example/foo" silently mean "https://app.example".
  return url.origin;
}

/**
 * The registered app, or null if it is unknown *or* disabled — deliberately
 * indistinguishable, so a caller cannot use the response to enumerate app ids.
 */
export async function lookupActiveApp(db: D1Database, id: unknown): Promise<App | null> {
  if (!isValidAppId(id)) return null;

  const row = await db
    .prepare('SELECT id, origin, repo, created_at FROM apps WHERE id = ? AND disabled_at IS NULL')
    .bind(id)
    .first<AppRow>();

  if (row === null) return null;
  return { id: row.id, origin: row.origin, repo: row.repo, createdAt: row.created_at };
}

/**
 * The whole registry, for the authed `GET /apps`. Disabled apps are included
 * here — unlike `lookupActiveApp`, which must not let a caller learn what
 * exists. This one is behind the token, and the reader IS the person who
 * disabled the row.
 */
export async function listApps(db: D1Database): Promise<(App & { disabled: boolean })[]> {
  const rows = await db
    .prepare('SELECT id, origin, repo, created_at, disabled_at FROM apps ORDER BY id ASC')
    .all<AppRow & { disabled_at: number | null }>();

  return rows.results.map((row) => ({
    id: row.id,
    origin: row.origin,
    repo: row.repo,
    createdAt: row.created_at,
    disabled: row.disabled_at !== null,
  }));
}

/** Whether a request's `Origin` header matches what the app registered. */
export function originAllows(app: App, origin: string | null | undefined): boolean {
  const seen = normalizeOrigin(origin);
  if (seen === null) return false;

  // A row that does not normalize is a registration bug, and the safe reading of
  // a bug here is "allow nothing" rather than "allow whatever was typed".
  const registered = normalizeOrigin(app.origin);
  if (registered === null) return false;

  return seen === registered;
}
