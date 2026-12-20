/**
 * `POST /report` — the one public write path, and the whole reason this service
 * exists. Everything here runs for somebody on a phone who has just typed a
 * sentence about something being broken, so every refusal has to be one the
 * embed can turn into a sentence back.
 */

import { lookupActiveApp, originAllows } from '../lib/apps.ts';
import { allowedOrigin, corsHeaders, preflightHeaders } from '../lib/cors.ts';
import { bare, fail, json } from '../lib/http.ts';
import { MAX_PAYLOAD_BYTES, parseReport } from '../lib/schema.ts';

/** CORS preflight. The browser asks before it will send a JSON POST at all. */
export async function preflight(request: Request, env: Env): Promise<Response> {
  const allow = await allowedOrigin(env.DB, request.headers.get('Origin'));
  // A refused preflight is a 403 the browser reports as a CORS failure. It
  // carries no headers naming an origin, because there is none to name.
  return bare(allow === null ? 403 : 204, preflightHeaders(allow));
}

export async function postReport(request: Request, env: Env): Promise<Response> {
  const origin = request.headers.get('Origin');
  const cors = corsHeaders(await allowedOrigin(env.DB, origin));

  // Refused before the body is read. A client that lies about `Content-Length`
  // is not stopped by this — the field caps below are what actually hold — but
  // an honest one is told no without a gigabyte crossing the wire first.
  const declared = Number(request.headers.get('Content-Length'));
  if (Number.isFinite(declared) && declared > MAX_PAYLOAD_BYTES) {
    return fail(413, 'that is too large to send', cors);
  }

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return fail(400, 'expected JSON', cors);
  }

  const parsed = parseReport(payload);
  if (!parsed.ok) return fail(400, parsed.error, cors);
  const report = parsed.report;

  // Unknown and disabled are the same 404, deliberately: a caller must not be
  // able to use this endpoint to find out which app ids exist.
  const app = await lookupActiveApp(env.DB, report.app);
  if (app === null) return fail(404, 'unknown app', cors);

  if (!originAllows(app, origin)) return fail(403, 'that app is not served from here', cors);

  if (await isOverLimit(env, app.id, request)) {
    return fail(429, 'you have sent a few already — give it a minute', cors);
  }

  const id = crypto.randomUUID();
  const now = Date.now();

  await env.DB.prepare(
    `INSERT INTO reports (id, app_id, kind, body, subject, email, page_url, user_agent, viewport, build_id, status, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'new', ?, ?)`,
  )
    .bind(
      id,
      app.id,
      report.kind,
      report.body,
      report.subject,
      report.email,
      report.pageUrl,
      report.userAgent,
      report.viewport,
      report.buildId,
      now,
      now,
    )
    .run();

  return json(201, { id }, cors);
}

/**
 * The limiter, keyed per app and per address so one noisy page cannot spend
 * another app's allowance.
 *
 * **A limiter that throws lets the report through.** The asymmetry is the
 * point: refusing costs somebody the sentence they just typed, and they will
 * not type it again; accepting costs a row I can delete in the CLI. Recorded in
 * DECISIONS.md rather than left as a bare `catch`.
 */
async function isOverLimit(env: Env, appId: string, request: Request): Promise<boolean> {
  // No `CF-Connecting-IP` means this did not arrive through Cloudflare's edge —
  // in practice, a test or `wrangler dev`. Those share one bucket rather than
  // getting an unlimited one each.
  const ip = request.headers.get('CF-Connecting-IP') ?? 'unknown';
  try {
    const { success } = await env.RATE_LIMIT.limit({ key: `${appId}:${ip}` });
    return !success;
  } catch {
    return false;
  }
}
