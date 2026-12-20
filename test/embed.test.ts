import { SELF } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';

import source from '../dist/embed.min.js.txt';

/**
 * `GET /embed.js`. The bundle itself is checked by `scripts/check-embed.ts` —
 * size, self-containment, no dependencies. What is checked here is the route:
 * that what the Worker serves is byte-for-byte the file that was built, and
 * that the headers a host app's browser depends on are the ones that ship.
 */

const URL_ = 'https://feedback.test/embed.js';

describe('GET /embed.js', () => {
  it('serves exactly the built bundle', async () => {
    const response = await SELF.fetch(URL_);

    expect(response.status).toBe(200);
    expect(await response.text()).toBe(source);
  });

  it('is typed as javascript and refuses to be sniffed as anything else', async () => {
    const response = await SELF.fetch(URL_);

    expect(response.headers.get('content-type')).toBe('text/javascript; charset=utf-8');
    expect(response.headers.get('x-content-type-options')).toBe('nosniff');
  });

  it('is cacheable, but only for minutes', async () => {
    const response = await SELF.fetch(URL_);

    expect(response.headers.get('cache-control')).toBe('public, max-age=300');
  });

  it('answers a matching If-None-Match with an empty 304', async () => {
    const first = await SELF.fetch(URL_);
    const etag = first.headers.get('etag');
    expect(etag).toBeTruthy();

    const second = await SELF.fetch(URL_, { headers: { 'If-None-Match': etag ?? '' } });

    expect(second.status).toBe(304);
    expect(second.headers.get('etag')).toBe(etag);
    expect(await second.text()).toBe('');
  });

  it('serves the bundle again when the validator does not match', async () => {
    const response = await SELF.fetch(URL_, { headers: { 'If-None-Match': 'W/"stale"' } });

    expect(response.status).toBe(200);
    expect(await response.text()).toBe(source);
  });

  it('answers HEAD with the headers and no body', async () => {
    const response = await SELF.fetch(URL_, { method: 'HEAD' });

    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('text/javascript; charset=utf-8');
    expect(await response.text()).toBe('');
  });

  it('refuses anything but GET and HEAD', async () => {
    const response = await SELF.fetch(URL_, { method: 'POST' });

    expect(response.status).toBe(405);
    expect(response.headers.get('allow')).toBe('GET, HEAD');
  });
});
