import { env } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { isValidAppId, lookupActiveApp, normalizeOrigin, originAllows } from '../src/lib/apps.ts';
import type { App } from '../src/lib/apps.ts';

async function register(id: string, origin: string, disabledAt: number | null = null) {
  await env.DB.prepare('INSERT INTO apps (id, origin, created_at, disabled_at) VALUES (?, ?, ?, ?)')
    .bind(id, origin, Date.now(), disabledAt)
    .run();
}

beforeEach(async () => {
  await env.DB.prepare('DELETE FROM reports').run();
  await env.DB.prepare('DELETE FROM apps').run();
});

describe('the schema', () => {
  it('applies, so the migration is valid SQL against real D1', async () => {
    const tables = await env.DB.prepare(
      "SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name",
    ).all<{ name: string }>();
    expect(tables.results.map((r) => r.name)).toEqual(expect.arrayContaining(['apps', 'reports']));
  });

  it('has the triage index, which is the reason D1 was chosen over KV', async () => {
    const index = await env.DB.prepare(
      "SELECT sql FROM sqlite_master WHERE type = 'index' AND name = 'reports_triage'",
    ).first<{ sql: string }>();
    expect(index?.sql).toContain('app_id');
    expect(index?.sql).toContain('status');
  });

  it('refuses a status the CHECK constraint does not know', async () => {
    await register('demo', 'https://demo.example');
    const insert = env.DB.prepare(
      'INSERT INTO reports (id, app_id, body, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
    ).bind('r1', 'demo', 'hi', 'nonsense', 1, 1);
    await expect(insert.run()).rejects.toThrow();
  });

  it('refuses a report for an app that does not exist', async () => {
    const insert = env.DB.prepare(
      'INSERT INTO reports (id, app_id, body, created_at, updated_at) VALUES (?, ?, ?, ?, ?)',
    ).bind('r1', 'never-registered', 'hi', 1, 1);
    await expect(insert.run()).rejects.toThrow();
  });
});

describe('isValidAppId', () => {
  it.each(['example-app', 'a', 'app1', 'a-b-c'])('accepts %j', (id) => {
    expect(isValidAppId(id)).toBe(true);
  });

  it.each([
    ['', 'empty'],
    ['-leading', 'leading hyphen'],
    ['trailing-', 'trailing hyphen'],
    ['Example-App', 'uppercase'],
    ["a'; DROP TABLE reports; --", 'sql in a slug'],
    ['a b', 'a space'],
    ['../etc', 'path traversal'],
    ['a'.repeat(65), 'too long'],
  ])('rejects %j (%s)', (id) => {
    expect(isValidAppId(id)).toBe(false);
  });

  it.each([null, undefined, 42, {}, []])('rejects the non-string %j', (id) => {
    expect(isValidAppId(id)).toBe(false);
  });
});

describe('normalizeOrigin', () => {
  it('canonicalises what a browser would send', () => {
    expect(normalizeOrigin('https://App.Example')).toBe('https://app.example');
    expect(normalizeOrigin('https://app.example/')).toBe('https://app.example');
    expect(normalizeOrigin('https://app.example/some/path')).toBe('https://app.example');
    expect(normalizeOrigin('https://app.example:443')).toBe('https://app.example');
    expect(normalizeOrigin('http://localhost:4321')).toBe('http://localhost:4321');
  });

  it('rejects the literal string "null", which is a real Origin header value', () => {
    expect(normalizeOrigin('null')).toBeNull();
  });

  it.each(['', '   ', 'app.example', 'file:///x', 'javascript:alert(1)', 'data:text/html,x'])(
    'rejects %j',
    (value) => {
      expect(normalizeOrigin(value)).toBeNull();
    },
  );

  it.each([null, undefined])('rejects %j', (value) => {
    expect(normalizeOrigin(value)).toBeNull();
  });
});

describe('originAllows', () => {
  const app: App = { id: 'demo', origin: 'https://demo.example', repo: null, createdAt: 0 };

  it('accepts the registered origin, however it was written down', () => {
    expect(originAllows(app, 'https://demo.example')).toBe(true);
    expect(originAllows({ ...app, origin: 'https://Demo.example/' }, 'https://demo.example')).toBe(
      true,
    );
  });

  const refused: [string | null, string][] = [
    ['https://demo.example.evil.test', 'a suffix attack'],
    ['https://evil.test', 'an unrelated origin'],
    ['http://demo.example', 'the same host over http'],
    ['https://demo.example:8443', 'the same host on another port'],
    ['null', 'a sandboxed iframe'],
    [null, 'no Origin header at all'],
  ];

  it.each(refused)('refuses %j (%s)', (origin) => {
    expect(originAllows(app, origin)).toBe(false);
  });

  it('fails closed when the registered origin is itself malformed', () => {
    const broken: App = { id: 'demo', origin: 'not-an-origin', repo: null, createdAt: 0 };
    expect(originAllows(broken, 'not-an-origin')).toBe(false);
  });
});

describe('lookupActiveApp', () => {
  it('finds a registered app', async () => {
    await register('demo', 'https://demo.example');
    const app = await lookupActiveApp(env.DB, 'demo');
    expect(app).toMatchObject({ id: 'demo', origin: 'https://demo.example' });
  });

  it('returns null for an unknown app', async () => {
    expect(await lookupActiveApp(env.DB, 'nobody')).toBeNull();
  });

  it('returns null for a disabled app, indistinguishably from unknown', async () => {
    await register('retired', 'https://retired.example', Date.now());
    expect(await lookupActiveApp(env.DB, 'retired')).toBeNull();
  });

  // Asserts the id is rejected *before* the query, which is the only thing that
  // distinguishes real validation from `typeof id === 'string'`. Seeding a row
  // the public API could never create is the point: if lookup ever stops
  // validating, it will find this row and the test will say so.
  it('rejects a malformed id before it reaches the database', async () => {
    await register('Example-App', 'https://travel.example');
    expect(await lookupActiveApp(env.DB, 'Example-App')).toBeNull();
  });

  // There is deliberately no test that the query binds its parameter rather than
  // interpolating it. One was written, and it passed against a version using
  // string concatenation — because `isValidAppId` refuses every hostile id
  // before the query runs, so no input this function accepts can tell the two
  // implementations apart. The test above is what actually defends this; the
  // binding is belt-and-braces, and a test that cannot fail is decoration.

  it('keeps two apps separate — the multi-app promise, asserted', async () => {
    await register('travel', 'https://travel.example');
    await register('other', 'https://other.example');

    const travel = await lookupActiveApp(env.DB, 'travel');
    const other = await lookupActiveApp(env.DB, 'other');

    expect(travel?.origin).toBe('https://travel.example');
    expect(other?.origin).toBe('https://other.example');
    expect(originAllows(travel!, 'https://other.example')).toBe(false);
  });
});
