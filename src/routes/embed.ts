/**
 * `GET /embed.js` — the client, served from the same origin it reports to.
 *
 * The bundle is imported as a text module, so the embed ships inside the
 * Worker: one deploy, one thing to be out of date, and no asset store holding a
 * file that must match the code that serves it.
 */

import { bare } from '../lib/http.ts';
import source from '../../dist/embed.min.js.txt';

/**
 * A weak validator over the bundle, computed once per isolate. FNV-1a, six
 * lines, because this identifies a build rather than protecting anything — a
 * digest from `crypto.subtle` would need a promise at module scope for no
 * benefit a cache can see.
 */
function fnv1a(value: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(36);
}

const etag = `W/"${fnv1a(source)}"`;

/**
 * Five minutes, not a year. This file runs in someone else's page and I cannot
 * purge their cache, so the TTL is how long I am willing to be wrong for after
 * shipping a fix. It is a few kilobytes on a Worker; the saving from a longer
 * TTL is not worth the exposure.
 */
const CACHE_CONTROL = 'public, max-age=300';

export function serveEmbed(request: Request): Response {
  const headers: Record<string, string> = {
    etag,
    'cache-control': CACHE_CONTROL,
  };

  // No CORS headers: a classic `<script src>` needs none, and there is nothing
  // here to grant anybody permission to read cross-origin.
  if (request.headers.get('If-None-Match') === etag) return bare(304, headers);

  return new Response(source, {
    headers: {
      ...headers,
      'content-type': 'text/javascript; charset=utf-8',
      // The one header that matters on a route serving somebody else's script:
      // without it a browser may sniff the body and run it as something else.
      'x-content-type-options': 'nosniff',
    },
  });
}
