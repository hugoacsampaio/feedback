import { env, SELF } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { isUrgent, type Kind, type Status } from '../src/lib/schema.ts';

/**
 * `GET /reports/summary` — the route the alert channel polls.
 *
 * Two things are asserted here that are not asserted anywhere else. The first
 * is the token, as on every read route. The second is the one this route exists
 * for: that nothing a reporter typed can come out of it. That is checked by
 * putting a distinctive string into every free-text column and proving it
 * appears nowhere in the response body — a check that fails if somebody later
 * adds `subject` or `body` to the SELECT for a good-looking reason.
 */

const TOKEN = 'test-token'; // matches the binding in vitest.config.ts
const auth = { Authorization: `Bearer ${TOKEN}` };

/** Present in every free-text column below, and in none of the identifiers. */
const SECRET = 'zzqqxx-reporter-typed-this';

interface SummaryBody {
  generatedAt: number;
  groups: {
    app: string;
    kind: Kind;
    status: Status;
    count: number;
    oldestCreatedAt: number;
  }[];
}

async function register(id: string) {
  await env.DB.prepare(
    'INSERT INTO apps (id, origin, created_at, disabled_at) VALUES (?, ?, ?, NULL)',
  )
    .bind(id, `https://${id}.example`, Date.now())
    .run();
}

let clock = 2_000_000;
async function seed(app: string, kind: Kind, status: Status): Promise<number> {
  clock += 1000;
  await env.DB.prepare(
    `INSERT INTO reports (id, app_id, kind, body, subject, email, page_url, user_agent, status, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(
      crypto.randomUUID(),
      app,
      kind,
      `${SECRET} body`,
      `${SECRET} subject`,
      `${SECRET}@example.com`,
      `https://${app}.example/${SECRET}`,
      SECRET,
      status,
      clock,
      clock,
    )
    .run();
  return clock;
}

async function summary(headers: Record<string, string> = auth): Promise<Response> {
  return SELF.fetch('https://feedback.test/reports/summary', { headers });
}

async function groups(): Promise<SummaryBody['groups']> {
  const response = await summary();
  expect(response.status).toBe(200);
  return (await response.json<SummaryBody>()).groups;
}

describe('GET /reports/summary', () => {
  beforeEach(async () => {
    await env.DB.prepare('DELETE FROM reports').run();
    await env.DB.prepare('DELETE FROM apps').run();
  });

  it('refuses without a token', async () => {
    expect((await summary({})).status).toBe(401);
  });

  it('refuses a wrong token', async () => {
    expect((await summary({ Authorization: 'Bearer nope' })).status).toBe(401);
  });

  it('is not reachable by the method the id route allows', async () => {
    // `/reports/summary` sits in front of `/reports/:id`. If that ordering were
    // ever reversed, a PATCH here would reach `patchReport` with the id
    // "summary" instead of being refused — so the refusal is the assertion.
    const response = await SELF.fetch('https://feedback.test/reports/summary', {
      method: 'PATCH',
      headers: { ...auth, 'content-type': 'application/json' },
      body: JSON.stringify({ status: 'fixed' }),
    });
    expect(response.status).toBe(405);
  });

  it('counts open reports grouped by app, kind and status', async () => {
    await register('alpha');
    await register('beta');
    await seed('alpha', 'bug', 'new');
    await seed('alpha', 'bug', 'new');
    await seed('alpha', 'recommend', 'new');
    await seed('beta', 'bug', 'triaged');

    expect(await groups()).toEqual([
      { app: 'alpha', kind: 'bug', status: 'new', count: 2, oldestCreatedAt: expect.any(Number) },
      {
        app: 'alpha',
        kind: 'recommend',
        status: 'new',
        count: 1,
        oldestCreatedAt: expect.any(Number),
      },
      {
        app: 'beta',
        kind: 'bug',
        status: 'triaged',
        count: 1,
        oldestCreatedAt: expect.any(Number),
      },
    ]);
  });

  it('keeps one app out of another app’s counts', async () => {
    await register('alpha');
    await register('beta');
    await seed('alpha', 'bug', 'new');

    const apps = (await groups()).map((g) => g.app);
    expect(apps).toEqual(['alpha']);
  });

  it('drops a report once it is no longer open, so the alert can go quiet', async () => {
    await register('alpha');
    await seed('alpha', 'bug', 'new');
    await seed('alpha', 'bug', 'fixed');
    await seed('alpha', 'bug', 'wontfix');

    expect(await groups()).toEqual([
      { app: 'alpha', kind: 'bug', status: 'new', count: 1, oldestCreatedAt: expect.any(Number) },
    ]);
  });

  it('reports the oldest report in each group, not the newest', async () => {
    await register('alpha');
    const first = await seed('alpha', 'bug', 'new');
    await seed('alpha', 'bug', 'new');

    const [group] = await groups();
    expect(group?.oldestCreatedAt).toBe(first);
  });

  it('carries nothing a reporter typed', async () => {
    await register('alpha');
    await seed('alpha', 'bug', 'new');
    await seed('alpha', 'recommend', 'triaged');

    const response = await summary();
    const text = await response.text();

    expect(text).not.toContain(SECRET);
    // Belt and braces: the column names too, in case a future SELECT adds one
    // whose value happens not to match the fixture.
    for (const field of ['body', 'subject', 'email', 'pageUrl', 'page_url', 'userAgent']) {
      expect(text).not.toContain(field);
    }
  });

  it('stamps the response with the server clock', async () => {
    const before = Date.now();
    const response = await summary();
    const { generatedAt } = await response.json<SummaryBody>();
    expect(generatedAt).toBeGreaterThanOrEqual(before);
  });
});

describe('the two lanes', () => {
  it('puts bug in the lane that interrupts and leaves the rest to accumulate', () => {
    expect(isUrgent('bug')).toBe(true);
    expect(isUrgent('recommend')).toBe(false);
    expect(isUrgent('praise')).toBe(false);
    expect(isUrgent('complaint')).toBe(false);
  });
});
