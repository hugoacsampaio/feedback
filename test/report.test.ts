import { env, SELF } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';

/**
 * `POST /report`, end to end through the real Worker: real workerd, real local
 * D1 with the real migrations, and the real rate limiter — miniflare implements
 * it as a fixed-window counter in a Durable Object rather than stubbing it out,
 * so the 429 path here is the 429 path that ships.
 */

const ORIGIN = 'https://demo.example';
const OTHER = 'https://other.example';

async function register(id: string, origin: string, disabledAt: number | null = null) {
  await env.DB.prepare('INSERT INTO apps (id, origin, created_at, disabled_at) VALUES (?, ?, ?, ?)')
    .bind(id, origin, Date.now(), disabledAt)
    .run();
}

/**
 * A fresh address per test. The limiter keys on `app:ip` and its state outlives
 * a single test, so sharing one address would make each test's result depend on
 * how many reports the tests before it happened to send.
 */
let addresses = 0;
function freshIp(): string {
  addresses += 1;
  return `192.0.2.${addresses}`;
}

interface PostOptions {
  origin?: string | null;
  ip?: string;
}

async function post(payload: unknown, options: PostOptions = {}): Promise<Response> {
  const headers = new Headers({ 'content-type': 'application/json' });
  const origin = options.origin === undefined ? ORIGIN : options.origin;
  if (origin !== null) headers.set('Origin', origin);
  headers.set('CF-Connecting-IP', options.ip ?? freshIp());

  return SELF.fetch('https://feedback.test/report', {
    method: 'POST',
    headers,
    body: typeof payload === 'string' ? payload : JSON.stringify(payload),
  });
}

async function countReports(): Promise<number> {
  const row = await env.DB.prepare('SELECT COUNT(*) AS n FROM reports').first<{ n: number }>();
  return row?.n ?? -1;
}

beforeEach(async () => {
  await env.DB.prepare('DELETE FROM reports').run();
  await env.DB.prepare('DELETE FROM apps').run();
});

describe('POST /report', () => {
  it('accepts a report and stores what was sent', async () => {
    await register('demo', ORIGIN);

    const response = await post({
      app: 'demo',
      body: 'the date picker jumps to next month',
      email: 'someone@example.com',
      pageUrl: 'https://demo.example/trips/example',
      userAgent: 'Mozilla/5.0 (iPhone)',
      viewport: '390x844',
      buildId: 'abc123',
    });

    expect(response.status).toBe(201);
    const { id } = await response.json<{ id: string }>();
    expect(id).toMatch(/^[0-9a-f-]{36}$/);

    const row = await env.DB.prepare('SELECT * FROM reports WHERE id = ?')
      .bind(id)
      .first<Record<string, unknown>>();

    expect(row).toMatchObject({
      app_id: 'demo',
      body: 'the date picker jumps to next month',
      email: 'someone@example.com',
      page_url: 'https://demo.example/trips/example',
      user_agent: 'Mozilla/5.0 (iPhone)',
      viewport: '390x844',
      build_id: 'abc123',
      status: 'new',
    });
  });

  it('stores NULL for a report with no email, never the string "undefined"', async () => {
    await register('demo', ORIGIN);
    const response = await post({
      app: 'demo',
      body: 'anonymous, because this app is not behind Access',
    });
    const { id } = await response.json<{ id: string }>();

    const row = await env.DB.prepare('SELECT email, page_url FROM reports WHERE id = ?')
      .bind(id)
      .first<{ email: string | null; page_url: string | null }>();

    expect(row?.email).toBeNull();
    expect(row?.page_url).toBeNull();
  });

  it('drops unknown fields rather than storing them', async () => {
    await register('demo', ORIGIN);
    const response = await post({
      app: 'demo',
      body: 'hello',
      // Everything the identity blob carries that must never leave the page.
      ip: '203.0.113.7',
      devicePosture: { serial: 'EXAMPLE-SERIAL' },
      status: 'fixed',
    });

    expect(response.status).toBe(201);
    const { id } = await response.json<{ id: string }>();
    const row = await env.DB.prepare('SELECT * FROM reports WHERE id = ?')
      .bind(id)
      .first<Record<string, unknown>>();

    expect(row?.['status']).toBe('new');
    expect(JSON.stringify(row)).not.toContain('203.0.113.7');
    expect(JSON.stringify(row)).not.toContain('EXAMPLE-SERIAL');
  });

  it('refuses an unknown app with a 404', async () => {
    await register('demo', ORIGIN);
    const response = await post({ app: 'nobody', body: 'hello' });
    expect(response.status).toBe(404);
    expect(await countReports()).toBe(0);
  });

  it('refuses a disabled app indistinguishably from an unknown one', async () => {
    await register('retired', ORIGIN, Date.now());
    await register('demo', ORIGIN);

    const disabled = await post({ app: 'retired', body: 'hello' });
    const unknown = await post({ app: 'nobody', body: 'hello' });

    expect(disabled.status).toBe(unknown.status);
    expect(await disabled.text()).toBe(await unknown.text());
    expect(await countReports()).toBe(0);
  });

  it('refuses a report from an origin the app did not register', async () => {
    await register('demo', ORIGIN);
    const response = await post({ app: 'demo', body: 'hello' }, { origin: OTHER });
    expect(response.status).toBe(403);
    expect(await countReports()).toBe(0);
  });

  it('refuses a report with no Origin header at all', async () => {
    await register('demo', ORIGIN);
    const response = await post({ app: 'demo', body: 'hello' }, { origin: null });
    expect(response.status).toBe(403);
    expect(await countReports()).toBe(0);
  });

  // Annotated rather than inferred: without it, `it.each` widens each row to a
  // different tuple type and the callback matches none of them.
  const malformed: [unknown, string][] = [
    [{ app: 'demo' }, 'no body'],
    [{ app: 'demo', body: '' }, 'an empty body'],
    [{ app: 'demo', body: '   ' }, 'a body of whitespace'],
    [{ body: 'hello' }, 'no app'],
    [{ app: 42, body: 'hello' }, 'a non-string app'],
    [{ app: 'demo', body: 42 }, 'a non-string body'],
    [{ app: 'demo', body: 'hi', email: 42 }, 'a non-string email'],
    ['not json at all', 'a body that is not JSON'],
    ['[1,2,3]', 'a JSON array'],
    ['"a string"', 'a JSON string'],
  ];

  it.each(malformed)('refuses %j (%s) with a 400', async (payload) => {
    await register('demo', ORIGIN);
    const response = await post(payload);
    expect(response.status).toBe(400);
    expect(await countReports()).toBe(0);
  });

  it('refuses a body over 4 KB and writes nothing', async () => {
    await register('demo', ORIGIN);
    const response = await post({ app: 'demo', body: 'x'.repeat(4097) });

    expect(response.status).toBe(400);
    expect(await countReports()).toBe(0);
  });

  it('accepts a body of exactly 4 KB, so the cap is the cap and not one less', async () => {
    await register('demo', ORIGIN);
    const response = await post({ app: 'demo', body: 'x'.repeat(4096) });
    expect(response.status).toBe(201);
  });

  it('measures the cap in bytes, so multi-byte characters cannot smuggle past it', async () => {
    await register('demo', ORIGIN);
    // 2,000 four-byte emoji is 8,000 bytes but only 4,000 UTF-16 units — under
    // the cap by `.length`, over it by what the database actually stores.
    const response = await post({ app: 'demo', body: '\u{1F600}'.repeat(2000) });
    expect(response.status).toBe(400);
    expect(await countReports()).toBe(0);
  });

  it('refuses an oversized payload before reading it', async () => {
    await register('demo', ORIGIN);
    const response = await post({ app: 'demo', body: 'x'.repeat(20_000) });

    expect(response.status).toBe(413);
    expect(await countReports()).toBe(0);
  });
});

/**
 * Sends until the limiter refuses. The window is aligned to the wall clock —
 * miniflare's epoch is `floor(Date.now() / 60000)` — so a burst that straddles
 * a rollover sees its counter reset and the last request succeed. That is a
 * ~0.02% flake, and a flake that rare gets disabled a year from now instead of
 * debugged, so a burst that rolled is retried on a fresh address rather than
 * asserted on.
 */
async function burst(app: string, size: number): Promise<{ statuses: number[]; last: Response }> {
  for (let attempt = 0; attempt < 5; attempt++) {
    const ip = freshIp();
    const before = Math.floor(Date.now() / 60_000);

    const statuses: number[] = [];
    let last: Response | undefined;
    for (let i = 0; i < size; i++) {
      last = await post({ app, body: `report ${i}` }, { ip });
      statuses.push(last.status);
    }

    if (Math.floor(Date.now() / 60_000) === before && last !== undefined) {
      return { statuses, last };
    }
  }
  throw new Error('the rate-limit window rolled on every attempt');
}

/**
 * `kind` is validated in three places that must agree: the SQLite CHECK in
 * 0002_kind.sql, `isKind()` in schema.ts, and the embed's own COPY table.
 * These run against real D1 through real workerd, so a value one accepts and
 * another rejects fails here rather than in production.
 */
describe('POST /report — kind and subject', () => {
  it('defaults to bug when no kind is sent, so a deployed embed keeps working', async () => {
    await register('demo', ORIGIN);
    const response = await post({ app: 'demo', body: 'the map link is wrong' });
    expect(response.status).toBe(201);

    const { id } = await response.json<{ id: string }>();
    const row = await env.DB.prepare('SELECT kind, subject FROM reports WHERE id = ?')
      .bind(id)
      .first<Record<string, unknown>>();
    expect(row).toMatchObject({ kind: 'bug', subject: null });
  });

  it('stores every kind the CHECK constraint allows', async () => {
    await register('demo', ORIGIN);
    for (const kind of ['bug', 'recommend', 'praise', 'complaint']) {
      const response = await post({ app: 'demo', body: `a ${kind}`, kind, subject: 'Exampleland' });
      expect(response.status, kind).toBe(201);

      const { id } = await response.json<{ id: string }>();
      const row = await env.DB.prepare('SELECT kind, subject FROM reports WHERE id = ?')
        .bind(id)
        .first<Record<string, unknown>>();
      expect(row).toMatchObject({ kind, subject: 'Exampleland' });
    }
  });

  it('refuses an unknown kind rather than filing it as a bug', async () => {
    /* Coercing would silently file somebody's recommendation as a bug — the
       same class of mistake as truncating their text. */
    await register('demo', ORIGIN);
    const response = await post({ app: 'demo', body: 'x', kind: 'suggestion' });
    expect(response.status).toBe(400);
  });

  it('still requires a body, whatever the kind', async () => {
    await register('demo', ORIGIN);
    const response = await post({
      app: 'demo',
      body: '   ',
      kind: 'praise',
      subject: 'Cafe Example',
    });
    expect(response.status).toBe(400);
  });

  it('rejects an over-long subject rather than truncating it', async () => {
    await register('demo', ORIGIN);
    const response = await post({
      app: 'demo',
      body: 'x',
      kind: 'recommend',
      subject: 'a'.repeat(201),
    });
    expect(response.status).toBe(400);
  });
});

describe('the rate limiter', () => {
  it('refuses the sixth report from one address in a minute', async () => {
    await register('demo', ORIGIN);
    const { statuses } = await burst('demo', 6);
    expect(statuses).toEqual([201, 201, 201, 201, 201, 429]);
    expect(await countReports()).toBe(5);
  });

  it('keys per app, so one app cannot spend another the allowance', async () => {
    await register('demo', ORIGIN);
    await register('second', ORIGIN);

    const ip = freshIp();
    for (let i = 0; i < 5; i++) await post({ app: 'demo', body: `report ${i}` }, { ip });

    // Same address, different app: a fresh bucket, not the exhausted one.
    const response = await post({ app: 'second', body: 'still allowed' }, { ip });
    expect(response.status).toBe(201);
  });
});

describe('CORS', () => {
  it('answers a preflight from the registered origin', async () => {
    await register('demo', ORIGIN);
    const response = await SELF.fetch('https://feedback.test/report', {
      method: 'OPTIONS',
      headers: { Origin: ORIGIN, 'Access-Control-Request-Method': 'POST' },
    });

    expect(response.status).toBe(204);
    expect(response.headers.get('access-control-allow-origin')).toBe(ORIGIN);
    expect(response.headers.get('access-control-allow-methods')).toContain('POST');
    expect(response.headers.get('vary')).toBe('Origin');
    // This Worker never wants a cookie; the identity comes in the payload.
    expect(response.headers.get('access-control-allow-credentials')).toBeNull();
  });

  it('refuses a preflight from an origin no app registered', async () => {
    await register('demo', ORIGIN);
    const response = await SELF.fetch('https://feedback.test/report', {
      method: 'OPTIONS',
      headers: { Origin: OTHER, 'Access-Control-Request-Method': 'POST' },
    });

    expect(response.status).toBe(403);
    expect(response.headers.get('access-control-allow-origin')).toBeNull();
  });

  it('names no origin for a request from an unregistered one', async () => {
    await register('demo', ORIGIN);
    const response = await post({ app: 'demo', body: 'hello' }, { origin: OTHER });
    expect(response.headers.get('access-control-allow-origin')).toBeNull();
    expect(response.headers.get('vary')).toBe('Origin');
  });

  it('keeps the headers on a 429, so the embed can read the status and say why', async () => {
    await register('demo', ORIGIN);
    const { last } = await burst('demo', 6);

    expect(last.status).toBe(429);
    expect(last.headers.get('access-control-allow-origin')).toBe(ORIGIN);
    const { error } = await last.json<{ error: string }>();
    expect(error).toMatch(/minute/);
  });

  it('keeps the headers on a 400, which is the same problem in a different shape', async () => {
    await register('demo', ORIGIN);
    const response = await post({ app: 'demo', body: '' });

    expect(response.status).toBe(400);
    expect(response.headers.get('access-control-allow-origin')).toBe(ORIGIN);
  });
});

describe('the router', () => {
  it('has nothing at the root to find', async () => {
    const response = await SELF.fetch('https://feedback.test/');
    expect(response.status).toBe(404);
    expect(await response.text()).toBe('');
  });

  it('refuses a GET on /report with a 405 rather than pretending it is missing', async () => {
    const response = await SELF.fetch('https://feedback.test/report');
    expect(response.status).toBe(405);
    expect(response.headers.get('allow')).toContain('POST');
  });
});
