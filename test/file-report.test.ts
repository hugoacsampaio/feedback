import { env, SELF } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { isValidAppRepo } from '../src/lib/apps.ts';
import { issueBody, issueTitle, run } from '../scripts/lib/bugs.ts';
import type { Report } from '../src/lib/schema.ts';

/**
 * Routing a report to the repository that owns its app.
 *
 * There are two travel apps and they file into two different repositories, so
 * the assertions that matter are the ones proving nothing here knows either
 * name: the same command sends one report to one repo and another report to
 * another, purely from the registry.
 */

const TOKEN = 'test-token';

function deps(overrides: Partial<Parameters<typeof run>[1]> = {}) {
  return {
    fetch: SELF.fetch.bind(SELF),
    endpoint: 'https://feedback.test',
    token: TOKEN,
    now: 2_000_000_000_000,
    color: false,
    columns: 80,
    ...overrides,
  };
}

/** Records what it was asked to create instead of talking to GitHub. */
function recorder(result: { ok: true; value: string } | { ok: false; message: string }) {
  const calls: { repo: string; title: string; body: string }[] = [];
  return {
    calls,
    createIssue: (issue: { repo: string; title: string; body: string }) => {
      calls.push(issue);
      return Promise.resolve(result);
    },
  };
}

async function register(id: string, repo: string | null) {
  await env.DB.prepare(
    'INSERT INTO apps (id, origin, repo, created_at, disabled_at) VALUES (?, ?, ?, ?, NULL)',
  )
    .bind(id, `https://${id}.example`, repo, Date.now())
    .run();
}

let seq = 0;
async function seed(app: string, body: string, subject: string | null): Promise<string> {
  seq += 1;
  const id = `report-${seq}`;
  await env.DB.prepare(
    `INSERT INTO reports (id, app_id, kind, body, subject, email, page_url, status, created_at, updated_at)
     VALUES (?, ?, 'recommend', ?, ?, 'someone@example.com', 'https://x.example/p', 'new', ?, ?)`,
  )
    .bind(id, app, body, subject, 1_000, 1_000)
    .run();
  return id;
}

async function statusOf(id: string): Promise<string> {
  const row = await env.DB.prepare('SELECT status FROM reports WHERE id = ?')
    .bind(id)
    .first<{ status: string }>();
  return row?.status ?? 'missing';
}

/**
 * The defect this suite did not catch until 2026-09-17, written as the tests
 * that would have.
 *
 * Every assertion above proved `--file` created the right issue in the right
 * repository and then marked the report. None of them asked what happened to
 * the report AFTERWARDS — so `triaged` looked correct while leaving routed
 * reports in the open queue for days, printing at every session start and
 * holding the alert issue open. The cost of routing work was that nothing
 * anybody could see changed.
 */
describe('a filed report leaves the queue', () => {
  beforeEach(async () => {
    await env.DB.prepare('DELETE FROM reports').run();
    await env.DB.prepare('DELETE FROM apps').run();
  });

  async function fileIt(app: string): Promise<string> {
    await register(app, `someone/${app}`);
    const id = await seed(app, 'something', null);
    const result = await run(
      ['--file', id],
      deps(recorder({ ok: true, value: 'https://g.test/1' })),
    );
    expect(result.code).toBe(0);
    return id;
  }

  it('is gone from the default list, which is the work queue', async () => {
    const id = await fileIt('alpha');

    const listed = await run([], deps());
    expect(listed.out.join('\n')).not.toContain(id.slice(0, 8));
  });

  it('is gone from the summary the alert counts, so the issue can close', async () => {
    await fileIt('alpha');

    const response = await SELF.fetch('https://feedback.test/reports/summary', {
      headers: { authorization: `Bearer ${TOKEN}` },
    });
    const summary = (await response.json()) as { groups: { status: string }[] };
    expect(summary.groups).toHaveLength(0);
  });

  it('is still findable by asking for it, so routing is not hiding', async () => {
    const id = await fileIt('alpha');

    const listed = await run(['--status', 'filed'], deps());
    expect(listed.code).toBe(0);
    expect(listed.out.join('\n')).toContain(id.slice(0, 8));
  });

  it('leaves a report nobody filed exactly where it was', async () => {
    await register('beta', 'someone/beta');
    const untouched = await seed('beta', 'still waiting', null);

    const listed = await run([], deps());
    expect(listed.out.join('\n')).toContain(untouched.slice(0, 8));
  });
});

/**
 * `--filed` must not exist as a hand-settable flag. It would sit one letter
 * from `--file` and do the opposite of it: drop a report out of the queue
 * having never created the issue that is supposed to replace it.
 */
/**
 * The error messages that name the valid statuses are built from STATUSES.
 *
 * Both were typed out by hand and both listed four statuses after there were
 * five — telling a caller a set of valid values that did not match the set
 * actually accepted. Asserting on `filed` specifically is what makes this fail
 * if either one goes back to a literal.
 */
describe('the valid-status messages name every status', () => {
  it('names filed when GET /reports refuses one', async () => {
    const response = await SELF.fetch('https://feedback.test/reports?status=nonsense', {
      headers: { authorization: `Bearer ${TOKEN}` },
    });
    expect(response.status).toBe(400);
    const body = (await response.json()) as { error: string };
    expect(body.error).toContain('filed');
  });

  it('names filed when PATCH /reports/:id refuses one', async () => {
    const response = await SELF.fetch('https://feedback.test/reports/whatever', {
      method: 'PATCH',
      headers: { authorization: `Bearer ${TOKEN}`, 'content-type': 'application/json' },
      body: JSON.stringify({ status: 'nonsense' }),
    });
    expect(response.status).toBe(400);
    const body = (await response.json()) as { error: string };
    expect(body.error).toContain('filed');
  });
});

describe('--filed is not a flag', () => {
  beforeEach(async () => {
    await env.DB.prepare('DELETE FROM reports').run();
    await env.DB.prepare('DELETE FROM apps').run();
  });

  it('is refused rather than silently marking the report', async () => {
    await register('alpha', 'someone/alpha');
    const id = await seed('alpha', 'something', null);

    const result = await run(['--filed', id], deps());

    expect(result.code).toBe(1);
    expect(result.err.join('\n')).toContain('unknown flag --filed');
    expect(await statusOf(id)).toBe('new');
  });

  it('still filters for them with --status filed', async () => {
    const result = await run(['--status', 'filed'], deps());
    expect(result.code).toBe(0);
  });
});

describe('npm run bugs --file', () => {
  beforeEach(async () => {
    await env.DB.prepare('DELETE FROM reports').run();
    await env.DB.prepare('DELETE FROM apps').run();
  });

  it('sends each app’s report to that app’s own repository', async () => {
    await register('example-app', 'someone/example-app');
    await register('example-guides', 'someone/example-guides');
    const first = await seed('example-app', 'the map does not load', null);
    const second = await seed('example-guides', 'Cafe Example', 'Exampleland');

    const one = recorder({ ok: true, value: 'https://github.test/1' });
    await run(['--file', first], deps(one));
    const two = recorder({ ok: true, value: 'https://github.test/2' });
    await run(['--file', second], deps(two));

    // The whole requirement, in one assertion: two apps, two repos, one command
    // that names neither.
    expect(one.calls[0]?.repo).toBe('someone/example-app');
    expect(two.calls[0]?.repo).toBe('someone/example-guides');
  });

  it('marks the report filed once it is filed — not triaged, not fixed', async () => {
    await register('alpha', 'someone/alpha');
    const id = await seed('alpha', 'something', null);

    const rec = recorder({ ok: true, value: 'https://github.test/3' });
    const result = await run(['--file', id], deps(rec));

    expect(result.code).toBe(0);
    /* `fixed` would claim the work has happened. `triaged` is what this used to
       set, and it left the report in the open queue for good — see the queue
       test below, which is the one that would have caught it. */
    expect(await statusOf(id)).toBe('filed');
  });

  it('refuses when the app has no repository, and says how to set one', async () => {
    await register('alpha', null);
    const id = await seed('alpha', 'something', null);

    const rec = recorder({ ok: true, value: 'https://github.test/4' });
    const result = await run(['--file', id], deps(rec));

    expect(result.code).toBe(1);
    expect(rec.calls).toHaveLength(0);
    expect(result.err.join('\n')).toContain('--set-repo');
    // Unchanged: a refusal must not half-file anything.
    expect(await statusOf(id)).toBe('new');
  });

  it('does not mark the report when the issue could not be created', async () => {
    await register('alpha', 'someone/alpha');
    const id = await seed('alpha', 'something', null);

    const rec = recorder({ ok: false, message: 'gh said no' });
    const result = await run(['--file', id], deps(rec));

    expect(result.code).toBe(1);
    expect(await statusOf(id)).toBe('new');
  });

  it('refuses an unknown report without touching the registry', async () => {
    const rec = recorder({ ok: true, value: 'https://github.test/5' });
    const result = await run(['--file', 'no-such-report'], deps(rec));

    expect(result.code).toBe(1);
    expect(rec.calls).toHaveLength(0);
  });

  it('says so rather than crashing where there is no way to spawn gh', async () => {
    await register('alpha', 'someone/alpha');
    const id = await seed('alpha', 'something', null);

    const result = await run(['--file', id], deps());
    expect(result.code).toBe(1);
    expect(await statusOf(id)).toBe('new');
  });

  it('takes a report id and nothing else', async () => {
    expect((await run(['--file'], deps())).code).toBe(1);
    expect((await run(['--file', 'x', '--app', 'y'], deps())).code).toBe(1);
  });
});

describe('filing the same report twice', () => {
  beforeEach(async () => {
    await env.DB.prepare('DELETE FROM reports').run();
    await env.DB.prepare('DELETE FROM apps').run();
  });

  /** Stands in for a repo that already has an issue citing the report. */
  function finder(result: { ok: true; value: string | null } | { ok: false; message: string }) {
    const calls: { repo: string; needle: string }[] = [];
    return {
      calls,
      findIssue: (repo: string, needle: string) => {
        calls.push({ repo, needle });
        return Promise.resolve(result);
      },
    };
  }

  it('does not open a second issue when one already cites the report', async () => {
    await register('alpha', 'someone/alpha');
    const id = await seed('alpha', 'something', null);

    const rec = recorder({ ok: true, value: 'https://github.test/new' });
    const find = finder({ ok: true, value: 'https://github.test/already' });
    const result = await run(['--file', id], deps({ ...rec, ...find }));

    expect(result.code).toBe(0);
    expect(rec.calls).toHaveLength(0);
    expect(result.out.join('\n')).toContain('already filed');
    expect(result.out.join('\n')).toContain('https://github.test/already');
  });

  it('finishes the half-done run by marking the report', async () => {
    // The exact state a create-succeeded-then-mark-failed run leaves behind.
    await register('alpha', 'someone/alpha');
    const id = await seed('alpha', 'something', null);

    const rec = recorder({ ok: true, value: 'https://github.test/new' });
    const find = finder({ ok: true, value: 'https://github.test/already' });
    await run(['--file', id], deps({ ...rec, ...find }));

    expect(await statusOf(id)).toBe('filed');
  });

  it('searches the app’s own repo, for this report’s id', async () => {
    await register('alpha', 'someone/alpha');
    const id = await seed('alpha', 'something', null);

    const rec = recorder({ ok: true, value: 'https://github.test/new' });
    const find = finder({ ok: true, value: null });
    await run(['--file', id], deps({ ...rec, ...find }));

    expect(find.calls[0]?.repo).toBe('someone/alpha');
    expect(find.calls[0]?.needle).toBe(id.slice(0, 8));
    // Nothing found, so it went ahead.
    expect(rec.calls).toHaveLength(1);
  });

  it('refuses rather than risking a duplicate when the search itself fails', async () => {
    await register('alpha', 'someone/alpha');
    const id = await seed('alpha', 'something', null);

    const rec = recorder({ ok: true, value: 'https://github.test/new' });
    const find = finder({ ok: false, message: 'gh is offline' });
    const result = await run(['--file', id], deps({ ...rec, ...find }));

    expect(result.code).toBe(1);
    // The point: a search that errors must NOT fall through to creating.
    expect(rec.calls).toHaveLength(0);
    expect(await statusOf(id)).toBe('new');
  });
});

describe('what the issue says', () => {
  const base: Report = {
    id: '0a1b2c3d-0000-4000-8000-000000000001',
    app: 'example-guides',
    kind: 'recommend',
    body: 'Cafe Example for the Example Latte',
    subject: 'Exampleland',
    email: 'someone@example.com',
    pageUrl: 'https://example-guides.example/exampleland/eat',
    userAgent: 'iPhone',
    viewport: '402x812',
    buildId: null,
    status: 'new',
    createdAt: 1_000,
    updatedAt: 1_000,
  };

  it('leads the title with the place, because that is what a list is scanned by', () => {
    expect(issueTitle(base)).toBe('Exampleland: Cafe Example for the Example Latte');
  });

  it('manages without a subject', () => {
    expect(issueTitle({ ...base, subject: null })).toBe('Cafe Example for the Example Latte');
  });

  it('keeps a long first line to a title-shaped length', () => {
    const long = { ...base, subject: null, body: 'x'.repeat(400) };
    expect(issueTitle(long).length).toBeLessThanOrEqual(110);
  });

  it('uses only the first line, so a paragraph does not become a title', () => {
    const multi = { ...base, subject: null, body: 'first line\nsecond line' };
    expect(issueTitle(multi)).toBe('first line');
  });

  it('leaves the reporter’s email and the page URL out of the issue', () => {
    // The issue crosses into another repository. An address given to this
    // service was not given to that one, and the report id is enough to find
    // the rest from behind the token.
    const body = issueBody(base);
    expect(body).not.toContain('someone@example.com');
    expect(body).not.toContain('example-guides.example/exampleland');
    expect(body).not.toContain('iPhone');
  });

  it('quotes what was written and names where to read the rest', () => {
    const body = issueBody(base);
    expect(body).toContain('> Cafe Example for the Example Latte');
    expect(body).toContain('0a1b2c3d');
    expect(body).toContain('npm run bugs');
  });
});

describe('a repository reference', () => {
  it('accepts owner/name', () => {
    expect(isValidAppRepo('example-owner/example-guides')).toBe(true);
    expect(isValidAppRepo('a/b')).toBe(true);
    expect(isValidAppRepo('owner/name.with-dots_and_underscores')).toBe(true);
  });

  it('refuses anything that could become more than a --repo argument', () => {
    // Each of these would be accepted by a looser check and would then be
    // handed to `gh issue create --repo`.
    expect(isValidAppRepo('https://github.com/owner/name')).toBe(false);
    expect(isValidAppRepo('owner/name/extra')).toBe(false);
    expect(isValidAppRepo('owner')).toBe(false);
    expect(isValidAppRepo('/name')).toBe(false);
    expect(isValidAppRepo('owner/')).toBe(false);
    expect(isValidAppRepo('owner/..')).toBe(false);
    expect(isValidAppRepo('owner/../../etc')).toBe(false);
    expect(isValidAppRepo('-owner/name')).toBe(false);
    expect(isValidAppRepo('owner name/x')).toBe(false);
    expect(isValidAppRepo('')).toBe(false);
    expect(isValidAppRepo(null)).toBe(false);
  });
});

describe('GET /apps', () => {
  beforeEach(async () => {
    await env.DB.prepare('DELETE FROM reports').run();
    await env.DB.prepare('DELETE FROM apps').run();
  });

  it('refuses without the token', async () => {
    const response = await SELF.fetch('https://feedback.test/apps');
    expect(response.status).toBe(401);
  });

  it('returns each app with the repository that owns its work', async () => {
    await register('example-app', 'someone/example-app');
    await register('example-guides', null);

    const response = await SELF.fetch('https://feedback.test/apps', {
      headers: { Authorization: `Bearer ${TOKEN}` },
    });
    expect(response.status).toBe(200);
    const { apps } = await response.json<{
      apps: { id: string; repo: string | null; disabled: boolean }[];
    }>();

    expect(apps.map((a) => [a.id, a.repo])).toEqual([
      ['example-app', 'someone/example-app'],
      ['example-guides', null],
    ]);
  });

  it('carries no report data', async () => {
    await register('alpha', 'someone/alpha');
    await seed('alpha', 'a distinctive sentence somebody typed', 'Exampleland');

    const response = await SELF.fetch('https://feedback.test/apps', {
      headers: { Authorization: `Bearer ${TOKEN}` },
    });
    const text = await response.text();
    expect(text).not.toContain('distinctive sentence');
    expect(text).not.toContain('Exampleland');
  });
});
