import { env, SELF } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import type { Status } from '../src/lib/schema.ts';

/**
 * `GET /reports` and `PATCH /reports/:id` — the routes `npm run bugs` will
 * call, and the only two that read what people wrote. The token is the whole
 * of the protection on them, so most of what is asserted here is refusals.
 */

const TOKEN = 'test-token'; // matches the binding in vitest.config.ts
const auth = { Authorization: `Bearer ${TOKEN}` };

async function register(id: string, origin: string) {
  await env.DB.prepare(
    'INSERT INTO apps (id, origin, created_at, disabled_at) VALUES (?, ?, ?, NULL)',
  )
    .bind(id, origin, Date.now())
    .run();
}

let clock = 1_000_000;
async function seed(id: string, app: string, status: Status, body = 'something is broken') {
  clock += 1000;
  await env.DB.prepare(
    `INSERT INTO reports (id, app_id, body, email, page_url, status, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(
      id,
      app,
      body,
      'someone@example.com',
      'https://demo.example/trips/example',
      status,
      clock,
      clock,
    )
    .run();
}

interface ListBody {
  reports: {
    id: string;
    app: string;
    status: Status;
    email: string | null;
    pageUrl: string | null;
  }[];
}

async function list(query = '', headers: Record<string, string> = auth): Promise<Response> {
  return SELF.fetch(`https://feedback.test/reports${query}`, { headers });
}

async function ids(query = ''): Promise<string[]> {
  const response = await list(query);
  expect(response.status).toBe(200);
  const { reports } = await response.json<ListBody>();
  return reports.map((r) => r.id);
}

beforeEach(async () => {
  await env.DB.prepare('DELETE FROM reports').run();
  await env.DB.prepare('DELETE FROM apps').run();
  await register('travel', 'https://travel.example');
  await register('other', 'https://other.example');
});

describe('GET /reports without the token', () => {
  it('refuses a request with no Authorization header', async () => {
    await seed('r1', 'travel', 'new');
    const response = await list('', {});
    expect(response.status).toBe(401);
    expect(await response.text()).not.toContain('something is broken');
  });

  it.each([
    ['Bearer wrong-token', 'the wrong token'],
    ['Bearer ', 'an empty token'],
    ['Bearer test-token-with-more', 'the right token as a prefix'],
    ['test-token', 'the token with no scheme'],
    ['Basic dGVzdC10b2tlbg==', 'the token as basic auth'],
  ])('refuses %j (%s)', async (header) => {
    await seed('r1', 'travel', 'new');
    const response = await list('', { Authorization: header });
    expect(response.status).toBe(401);
  });

  it('accepts the scheme in any case, because RFC 6750 says it is case-insensitive', async () => {
    await seed('r1', 'travel', 'new');
    const response = await list('', { Authorization: `bearer ${TOKEN}` });
    expect(response.status).toBe(200);
  });
});

describe('GET /reports', () => {
  it('lists reports newest first', async () => {
    await seed('oldest', 'travel', 'new');
    await seed('middle', 'travel', 'new');
    await seed('newest', 'travel', 'new');

    expect(await ids()).toEqual(['newest', 'middle', 'oldest']);
  });

  it('returns the fields the CLI needs, in the shape the embed sends them', async () => {
    await seed('r1', 'travel', 'new');
    const { reports } = await (await list()).json<ListBody>();

    expect(reports[0]).toMatchObject({
      id: 'r1',
      app: 'travel',
      status: 'new',
      email: 'someone@example.com',
      pageUrl: 'https://demo.example/trips/example',
    });
  });

  it('shows only open reports by default — a work queue, not an archive', async () => {
    await seed('n', 'travel', 'new');
    await seed('t', 'travel', 'triaged');
    await seed('f', 'travel', 'fixed');
    await seed('w', 'travel', 'wontfix');

    expect((await ids()).sort()).toEqual(['n', 't']);
  });

  it('shows everything for ?status=all', async () => {
    await seed('n', 'travel', 'new');
    await seed('f', 'travel', 'fixed');
    await seed('w', 'travel', 'wontfix');

    expect((await ids('?status=all')).sort()).toEqual(['f', 'n', 'w']);
  });

  it('filters by one status', async () => {
    await seed('n', 'travel', 'new');
    await seed('f', 'travel', 'fixed');

    expect(await ids('?status=fixed')).toEqual(['f']);
  });

  it('keeps two apps separate — the multi-app promise, from the triage side', async () => {
    await seed('t1', 'travel', 'new');
    await seed('o1', 'other', 'new');

    expect(await ids('?app=travel')).toEqual(['t1']);
    expect(await ids('?app=other')).toEqual(['o1']);
    expect((await ids()).sort()).toEqual(['o1', 't1']);
  });

  it('combines the app and status filters rather than letting one win', async () => {
    await seed('t-new', 'travel', 'new');
    await seed('t-fixed', 'travel', 'fixed');
    await seed('o-fixed', 'other', 'fixed');

    expect(await ids('?app=travel&status=fixed')).toEqual(['t-fixed']);
  });

  it('honours a limit below the cap', async () => {
    for (let i = 0; i < 12; i++) await seed(`r${i}`, 'travel', 'new');
    expect(await ids('?limit=3')).toHaveLength(3);
  });

  it('caps the limit rather than trusting it', async () => {
    // 205 rows, because the cap is 200. The first version of this test seeded
    // twelve and asserted `?limit=1000` returned twelve — which it does whether
    // the cap exists or not. It passed against a handler with no cap at all,
    // which is the definition of decoration, so it seeds past the cap now.
    const statements = [];
    for (let i = 0; i < 205; i++) {
      clock += 1;
      statements.push(
        env.DB.prepare(
          `INSERT INTO reports (id, app_id, body, status, created_at, updated_at)
           VALUES (?, 'travel', 'bulk', 'new', ?, ?)`,
        ).bind(`bulk-${i}`, clock, clock),
      );
    }
    await env.DB.batch(statements);

    expect(await ids('?limit=1000')).toHaveLength(200);
  });

  it.each([
    '?app=Example-App',
    '?app=../etc',
    '?status=nonsense',
    '?limit=abc',
    '?limit=0',
    '?limit=-5',
  ])('refuses %j with a 400', async (query) => {
    await seed('r1', 'travel', 'new');
    const response = await list(query);
    expect(response.status).toBe(400);
  });
});

describe('PATCH /reports/:id', () => {
  async function patch(
    id: string,
    body: unknown,
    headers: Record<string, string> = auth,
  ): Promise<Response> {
    return SELF.fetch(`https://feedback.test/reports/${id}`, {
      method: 'PATCH',
      headers: { ...headers, 'content-type': 'application/json' },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    });
  }

  async function statusOf(id: string): Promise<string | undefined> {
    const row = await env.DB.prepare('SELECT status FROM reports WHERE id = ?')
      .bind(id)
      .first<{ status: string }>();
    return row?.status;
  }

  it('marks a report fixed and returns the row as it now stands', async () => {
    await seed('r1', 'travel', 'new');
    const response = await patch('r1', { status: 'fixed' });

    expect(response.status).toBe(200);
    const { report } = await response.json<{ report: { id: string; status: Status } }>();
    expect(report).toMatchObject({ id: 'r1', status: 'fixed' });
    expect(await statusOf('r1')).toBe('fixed');
  });

  it('moves updated_at, so the change has a time as well as a value', async () => {
    await seed('r1', 'travel', 'new');
    const before = await env.DB.prepare('SELECT updated_at FROM reports WHERE id = ?')
      .bind('r1')
      .first<{ updated_at: number }>();

    await patch('r1', { status: 'triaged' });

    const after = await env.DB.prepare('SELECT updated_at FROM reports WHERE id = ?')
      .bind('r1')
      .first<{ updated_at: number }>();

    expect(after?.updated_at ?? 0).toBeGreaterThan(before?.updated_at ?? 0);
  });

  it.each(['new', 'triaged', 'fixed', 'wontfix'])('accepts %j', async (status) => {
    await seed('r1', 'travel', 'new');
    expect((await patch('r1', { status })).status).toBe(200);
    expect(await statusOf('r1')).toBe(status);
  });

  const rejected: [unknown, string][] = [
    [{ status: 'nonsense' }, 'a status nobody defined'],
    [{ status: 42 }, 'a non-string status'],
    [{}, 'no status at all'],
    ['not json', 'a body that is not JSON'],
  ];

  it.each(rejected)('refuses %j (%s) and leaves the row alone', async (body) => {
    await seed('r1', 'travel', 'new');
    const response = await patch('r1', body);

    expect(response.status).toBe(400);
    expect(await statusOf('r1')).toBe('new');
  });

  it('refuses an unknown id with a 404', async () => {
    const response = await patch('never-existed', { status: 'fixed' });
    expect(response.status).toBe(404);
  });

  it('refuses without the token, and does not change the row', async () => {
    await seed('r1', 'travel', 'new');
    const response = await patch('r1', { status: 'fixed' }, {});

    expect(response.status).toBe(401);
    expect(await statusOf('r1')).toBe('new');
  });

  it('refuses a PATCH bearing the wrong token', async () => {
    await seed('r1', 'travel', 'new');
    const response = await patch('r1', { status: 'fixed' }, { Authorization: 'Bearer nope' });

    expect(response.status).toBe(401);
    expect(await statusOf('r1')).toBe('new');
  });
});

/**
 * `?subject=` — "what did people recommend in Exampleland".
 *
 * The wildcard cases are the ones worth having. `%` and `_` mean something to
 * SQLite's LIKE and nothing to the person typing a place name, and an
 * unescaped one returns MORE rows rather than an error — a wrong answer that
 * looks like a right one.
 */
describe('GET /reports?subject=', () => {
  let n = 0;
  async function seedSubject(app: string, subject: string | null) {
    n += 1;
    await env.DB.prepare(
      `INSERT INTO reports (id, app_id, kind, body, subject, status, created_at, updated_at)
       VALUES (?, ?, 'recommend', 'a place worth eating at', ?, 'new', ?, ?)`,
    )
      .bind(`subj-${n}`, app, subject, 5_000_000 + n, 5_000_000 + n)
      .run();
    return `subj-${n}`;
  }

  beforeEach(async () => {
    await env.DB.prepare('DELETE FROM reports').run();
    await env.DB.prepare('DELETE FROM apps').run();
    await register('alpha', 'https://alpha.example');
  });

  it('matches a substring, case-insensitively', async () => {
    const exampleland = await seedSubject('alpha', 'Exampleland, Examplia');
    await seedSubject('alpha', 'Otherville');

    expect(await ids('?subject=exampleland')).toEqual([exampleland]);
    expect(await ids('?subject=EXAMPLELAND')).toEqual([exampleland]);
    expect(await ids('?subject=Examplia')).toEqual([exampleland]);
  });

  it('leaves out reports with no subject at all', async () => {
    await seedSubject('alpha', null);
    expect(await ids('?subject=exampleland')).toEqual([]);
  });

  it('treats % as a character, not a wildcard', async () => {
    const literal = await seedSubject('alpha', 'the 100% place');
    await seedSubject('alpha', 'Otherville');

    // Unescaped, `%` alone would match every row including Otherville.
    expect(await ids('?subject=%25')).toEqual([literal]);
    expect(await ids('?subject=100%25')).toEqual([literal]);
  });

  it('treats _ as a character, not a single-character wildcard', async () => {
    const literal = await seedSubject('alpha', 'caf_bar');
    await seedSubject('alpha', 'cafebar');

    expect(await ids('?subject=caf_bar')).toEqual([literal]);
  });

  it('composes with kind and app rather than replacing them', async () => {
    await register('beta', 'https://beta.example');
    const mine = await seedSubject('alpha', 'Exampleland');
    await seedSubject('beta', 'Exampleland');

    expect(await ids('?subject=exampleland&app=alpha')).toEqual([mine]);
  });

  it('refuses an empty subject rather than matching everything', async () => {
    await seedSubject('alpha', 'Exampleland');
    const response = await list('?subject=%20%20');
    expect(response.status).toBe(400);
  });

  it('refuses a subject longer than the column allows', async () => {
    const response = await list(`?subject=${'x'.repeat(201)}`);
    expect(response.status).toBe(400);
  });
});
