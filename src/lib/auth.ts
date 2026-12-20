/**
 * The bearer token on `GET /reports` and `PATCH /reports/:id`.
 *
 * These are the read paths, and PROMPT.md's §Privacy makes this database as
 * private as the trips it describes: page URLs with trip slugs in them, and
 * whatever somebody typed, which for a travel app means booking references.
 * There is one token, it is a secret, and nothing else opens these routes.
 */

/**
 * Constant-time compare of two tokens, via their digests.
 *
 * Hashing first is not decoration. `timingSafeEqual` throws on a length
 * mismatch, so comparing the raw strings would turn "your token is the wrong
 * length" into an exception — a different code path, with a different response
 * time, for a fact an attacker would otherwise have to guess. Two SHA-256
 * digests are always 32 bytes, so the compare is reached every time and the
 * only thing it can reveal is equality.
 */
async function digest(value: string): Promise<ArrayBuffer> {
  return crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
}

function presentedToken(request: Request): string | null {
  const header = request.headers.get('Authorization');
  if (header === null) return null;

  // RFC 6750: the scheme is case-insensitive. A CLI that sends "bearer" is not
  // wrong, and refusing it would be a debugging session about capital letters.
  const match = /^Bearer[ ]+(.+)$/i.exec(header.trim());
  return match?.[1] ?? null;
}

export async function verifyToken(
  request: Request,
  configured: string | undefined,
): Promise<boolean> {
  // An unconfigured deployment must never read as an open one. No token set
  // means every authed request is refused, rather than every authed request
  // being allowed — which is what comparing undefined to undefined would do.
  if (typeof configured !== 'string' || configured === '') return false;

  const presented = presentedToken(request);
  if (presented === null || presented === '') return false;

  const [a, b] = await Promise.all([digest(presented), digest(configured)]);
  return crypto.subtle.timingSafeEqual(a, b);
}
