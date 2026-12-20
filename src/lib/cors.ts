/**
 * CORS for `POST /report`, which is the only cross-origin route here.
 *
 * The rule that matters is about *error* responses. A browser hides the status
 * and body of a response that carries no `Access-Control-Allow-Origin`, so a
 * 429 without CORS headers reaches the embed as an opaque network failure and
 * the best it can say is "something went wrong" — when it could say "you have
 * sent a few already, give it a minute". So every response to a request from a
 * registered origin carries the headers, including the refusals.
 *
 * Responses to an *unregistered* origin carry none. There is no origin here we
 * are willing to name, and that case is a developer wiring the embed up wrong,
 * not somebody on a phone trying to report a bug.
 */

import { normalizeOrigin } from './apps.ts';

/**
 * The value to echo in `Access-Control-Allow-Origin`, or null for "say nothing".
 * True when the origin belongs to *some* enabled app — a different question
 * from `originAllows`, which asks whether it belongs to *this* app and is what
 * actually gates a report. Echoing here only grants permission to read a
 * response that has already been decided on its own terms.
 *
 * This scans the registry rather than asking SQL for an equality match, because
 * a row written as `https://Demo.example/` is a registration that `originAllows`
 * honours and `WHERE origin = ?` would miss. The table holds one row per app I
 * have ever shipped — single digits — so correctness is the only thing worth
 * optimising for here.
 */
export async function allowedOrigin(db: D1Database, origin: string | null): Promise<string | null> {
  const seen = normalizeOrigin(origin);
  if (seen === null) return null;

  const rows = await db
    .prepare('SELECT origin FROM apps WHERE disabled_at IS NULL')
    .all<{ origin: string }>();

  for (const row of rows.results) {
    if (normalizeOrigin(row.origin) === seen) return seen;
  }
  return null;
}

/**
 * Headers for a report response. `Vary: Origin` is unconditional: the response
 * differs by origin whether or not this one was allowed, and a cache that does
 * not know that will serve one app's answer to another.
 *
 * The echoed value is the normalized origin, never the raw header — reflecting
 * unvalidated request text into a response header is how reflection bugs start,
 * and a browser's `Origin` is already in this form anyway.
 */
export function corsHeaders(allow: string | null): Record<string, string> {
  if (allow === null) return { vary: 'Origin' };
  return { vary: 'Origin', 'access-control-allow-origin': allow };
}

/**
 * Preflight headers. No `Access-Control-Allow-Credentials`: this Worker never
 * wants a cookie, and the identity it does want is fetched by the embed on the
 * host app's own origin and sent in the payload.
 */
export function preflightHeaders(allow: string | null): Record<string, string> {
  const headers = corsHeaders(allow);
  if (allow === null) return headers;
  return {
    ...headers,
    'access-control-allow-methods': 'POST, OPTIONS',
    'access-control-allow-headers': 'content-type',
    'access-control-max-age': '86400',
  };
}
