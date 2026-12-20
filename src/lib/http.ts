/**
 * Response helpers.
 *
 * Everything this service sends is JSON or nothing at all — there is no index
 * page and no error page, because there is no public read path to have one for.
 * A browser pointed at this Worker should find nothing to render.
 */

const JSON_TYPE = 'application/json; charset=utf-8';

export function json(
  status: number,
  body: unknown,
  headers: Record<string, string> = {},
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': JSON_TYPE, ...headers },
  });
}

/**
 * An error the caller is meant to read. The message says what to do about it
 * and never quotes what was sent: a validation error that echoes the input
 * would put a report body into a response, and from there into anything that
 * logs responses.
 */
export function fail(
  status: number,
  message: string,
  headers: Record<string, string> = {},
): Response {
  return json(status, { error: message }, headers);
}

/** A response with no body at all — 404s, 405s, and preflight. */
export function bare(status: number, headers: Record<string, string> = {}): Response {
  return new Response(null, { status, headers });
}
