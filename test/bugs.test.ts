import { env, SELF } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  DEFAULT_ENDPOINT,
  parseDevVars,
  resolveConfig,
  run,
  type Deps,
} from '../scripts/lib/bugs.ts';
import type { Status } from '../src/lib/schema.ts';

/**
 * `npm run bugs`'s core, driven end to end: argument parsing → the real
 * `/reports` and `/reports/:id` routes, real auth, real D1 → rendering. This
 * is the one place the CLI is exercised against something other than itself,
 * which is the point — see DECISIONS.md.
 */

const TOKEN = 'test-token'; // matches the binding in vitest.config.ts
const ENDPOINT = 'https://feedback.test';

function deps(overrides: Partial<Deps> = {}): Deps {
  return {
    fetch: SELF.fetch.bind(SELF),
    endpoint: ENDPOINT,
    token: TOKEN,
    now: 2_000_000,
    color: false,
    columns: 80,
    ...overrides,
  };
}

async function register(id: string, origin: string): Promise<void> {
  await env.DB.prepare(
    'INSERT INTO apps (id, origin, created_at, disabled_at) VALUES (?, ?, ?, NULL)',
  )
    .bind(id, origin, Date.now())
    .run();
}

interface SeedOptions {
  id: string;
  app: string;
  status: Status;
  body?: string;
  email?: string | null;
  pageUrl?: string | null;
  userAgent?: string | null;
  viewport?: string | null;
  buildId?: string | null;
  createdAt?: number;
  kind?: string;
  subject?: string | null;
}

/**
 * Undefined means "use the default"; an explicit `null` is a real value under
 * test and must reach the row as NULL, not fall back — the anonymous-report
 * tests below depend on that distinction.
 */
async function seed(opts: SeedOptions): Promise<void> {
  const at = opts.createdAt ?? 1_000_000;
  await env.DB.prepare(
    `INSERT INTO reports
       (id, app_id, kind, subject, body, email, page_url, user_agent, viewport, build_id, status, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(
      opts.id,
      opts.app,
      opts.kind ?? 'bug',
      opts.subject === undefined ? null : opts.subject,
      opts.body ?? 'something is broken',
      opts.email === undefined ? 'someone@example.com' : opts.email,
      opts.pageUrl === undefined ? 'https://demo.example/trips/example' : opts.pageUrl,
      opts.userAgent === undefined ? null : opts.userAgent,
      opts.viewport === undefined ? null : opts.viewport,
      opts.buildId === undefined ? null : opts.buildId,
      opts.status,
      at,
      at,
    )
    .run();
}

async function statusOf(id: string): Promise<string | undefined> {
  const row = await env.DB.prepare('SELECT status FROM reports WHERE id = ?')
    .bind(id)
    .first<{ status: string }>();
  return row?.status;
}

const throwingFetch = (() => {
  throw new Error('run() must not make a request when argument parsing fails');
}) as typeof fetch;

beforeEach(async () => {
  await env.DB.prepare('DELETE FROM reports').run();
  await env.DB.prepare('DELETE FROM apps').run();
  await register('travel', 'https://travel.example');
  await register('other', 'https://other.example');
});

describe('listing', () => {
  it('shows only new and triaged, newest first', async () => {
    await seed({ id: 'id-old-new', app: 'travel', status: 'new', createdAt: 1_000 });
    await seed({ id: 'id-new-triaged', app: 'travel', status: 'triaged', createdAt: 3_000 });
    await seed({ id: 'id-was-fixed', app: 'travel', status: 'fixed', createdAt: 2_000 });

    const result = await run([], deps());

    expect(result.code).toBe(0);
    expect(result.out[0]).toBe(`feedback · 2 open · ${ENDPOINT}`);
    const text = result.out.join('\n');
    expect(text.indexOf('id-new-triaged')).toBeLessThan(text.indexOf('id-old-new'));
    expect(text).not.toContain('id-was-fixed');
  });

  it("filters by --app, and surfaces the server's 400 for an invalid one", async () => {
    await seed({ id: 'id-travel', app: 'travel', status: 'new' });
    await seed({ id: 'id-other', app: 'other', status: 'new' });

    const filtered = await run(['--app', 'travel'], deps());
    expect(filtered.out.join('\n')).toContain('id-travel');
    expect(filtered.out.join('\n')).not.toContain('id-other');

    const bad = await run(['--app', 'Not-A-Valid-Id'], deps());
    expect(bad.code).toBe(1);
    expect(bad.err.join('\n')).toContain('app is not a valid app id');
    expect(bad.out).toEqual([]);
  });

  it('shows everything for --status all, and respects --limit', async () => {
    await seed({ id: 'id-a', app: 'travel', status: 'new', createdAt: 1_000 });
    await seed({ id: 'id-b', app: 'travel', status: 'fixed', createdAt: 2_000 });

    const all = await run(['--status', 'all'], deps());
    expect(all.out.join('\n')).toContain('id-a');
    expect(all.out.join('\n')).toContain('id-b');

    const limited = await run(['--status', 'all', '--limit', '1'], deps());
    expect(limited.out[0]).toBe(`feedback · 1 reports · ${ENDPOINT}`);
    const limitedText = limited.out.join('\n');
    expect([limitedText.includes('id-a'), limitedText.includes('id-b')]).toContain(true);
  });

  it('prints "nothing open" and no headings when the queue is empty', async () => {
    const result = await run([], deps());
    expect(result.code).toBe(0);
    expect(result.out).toEqual([`feedback · nothing open · ${ENDPOINT}`]);
  });

  it('wraps a long body to the given width and keeps the indent', async () => {
    const body = Array.from({ length: 30 }, (_, i) => `word${i}`).join(' ');
    await seed({ id: 'id-long', app: 'travel', status: 'new', body });

    const result = await run([], deps({ columns: 20 }));
    const startIndex = result.out.findIndex((line) => line.startsWith('  word0'));
    expect(startIndex).toBeGreaterThan(-1);

    const bodyLines = result.out.slice(startIndex).filter((line) => line.startsWith('  word'));
    expect(bodyLines.length).toBeGreaterThan(1);
    for (const line of bodyLines) expect(line.length).toBeLessThanOrEqual(22);
  });

  it('shows an identity line and omits the metadata line entirely when there is nothing to show', async () => {
    await seed({
      id: 'id-anon',
      app: 'travel',
      status: 'new',
      email: null,
      pageUrl: null,
      userAgent: null,
      viewport: null,
      buildId: null,
    });

    const result = await run([], deps());
    const headerIndex = result.out.findIndex((line) => line.startsWith('id-anon'));

    expect(result.out[headerIndex + 1]).toBe('  (anonymous)');
    // The next line is the blank line before the body — not a metadata line.
    expect(result.out[headerIndex + 2]).toBe('');
  });

  it('shows a metadata line built from whichever of viewport/build/UA are present', async () => {
    await seed({
      id: 'id-meta',
      app: 'travel',
      status: 'new',
      viewport: '390x844',
      buildId: '8f21c9',
      userAgent:
        'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
    });

    const result = await run([], deps());
    const headerIndex = result.out.findIndex((line) => line.startsWith('id-meta'));

    expect(result.out[headerIndex + 2]).toBe('  390x844 · build 8f21c9 · iPhone Safari');
  });
});

describe('marking', () => {
  it('marks a report fixed, updates the row, and confirms', async () => {
    await seed({ id: 'id-fix-me', app: 'travel', status: 'new' });

    const result = await run(['--fix', 'id-fix-me'], deps());

    expect(result.code).toBe(0);
    expect(result.out.join('\n')).toContain('marked fixed');
    expect(result.out.join('\n')).toContain('id-fix-me');
    expect(await statusOf('id-fix-me')).toBe('fixed');
  });

  it.each([
    ['--triaged', 'triaged'],
    ['--wontfix', 'wontfix'],
    ['--new', 'new'],
  ] as const)('%s marks the report %s', async (flag, status) => {
    await seed({ id: 'id-status', app: 'travel', status: 'new' });
    const result = await run([flag, 'id-status'], deps());
    expect(result.code).toBe(0);
    expect(await statusOf('id-status')).toBe(status);
  });

  it('refuses to mark an unknown id, and prints no report block', async () => {
    const result = await run(['--fix', 'does-not-exist'], deps());

    expect(result.code).toBe(1);
    expect(result.err.join('\n')).toContain('unknown report does-not-exist');
    expect(result.out).toEqual([]);
  });
});

describe('the token', () => {
  it('refuses a wrong token, and never echoes either token', async () => {
    await seed({ id: 'id-secret', app: 'travel', status: 'new' });

    const result = await run([], deps({ token: 'wrong-token' }));

    expect(result.code).toBe(1);
    expect(result.err.join('\n')).toContain('FEEDBACK_TOKEN');
    const everything = [...result.out, ...result.err].join('\n');
    expect(everything).not.toContain('wrong-token');
    expect(everything).not.toContain(TOKEN);
  });
});

describe('argument validation, before any request is made', () => {
  it.each([
    [['--bogus'], 'unknown flag --bogus'],
    [['--app'], '--app requires a value'],
    [['--status', 'nonsense'], '--status must be one of'],
    [['--fix'], '--fix requires a report id'],
    [['--fix', 'id1', '--app', 'travel'], 'cannot be combined with --fix/--triaged'],
    [['--fix', 'id1', '--triaged', 'id2'], 'only one of --fix/--triaged'],
  ])('rejects %j', async (argv, expectedSubstring) => {
    const result = await run(argv, deps({ fetch: throwingFetch }));
    expect(result.code).toBe(1);
    expect(result.err.join('\n')).toContain(expectedSubstring);
  });
});

describe('network failure', () => {
  it('says the endpoint is unreachable rather than throwing', async () => {
    const refusing = (() => Promise.reject(new Error('connect ECONNREFUSED'))) as typeof fetch;
    const result = await run([], deps({ fetch: refusing }));

    expect(result.code).toBe(1);
    expect(result.err.join('\n')).toContain('wrangler dev');
    expect(result.err.join('\n')).toContain(ENDPOINT);
  });
});

describe('parseDevVars', () => {
  it('parses KEY=value pairs, skipping blanks and comments, unquoting values', () => {
    const text = [
      '# a comment',
      '',
      'FEEDBACK_TOKEN=abc123',
      'FEEDBACK_URL="https://feedback.example"',
      "SINGLE='quoted'",
      'WITH_EQUALS=a=b=c',
      '  SPACED  =  value with spaces  ',
    ].join('\n');

    expect(parseDevVars(text)).toEqual({
      FEEDBACK_TOKEN: 'abc123',
      FEEDBACK_URL: 'https://feedback.example',
      SINGLE: 'quoted',
      WITH_EQUALS: 'a=b=c',
      SPACED: 'value with spaces',
    });
  });
});

describe('resolveConfig', () => {
  it('prefers process.env over .dev.vars for both token and endpoint', () => {
    const result = resolveConfig(
      { FEEDBACK_TOKEN: 'env-token', FEEDBACK_URL: 'https://env.example' },
      { FEEDBACK_TOKEN: 'file-token', FEEDBACK_URL: 'https://file.example' },
    );
    expect(result).toEqual({ token: 'env-token', endpoint: 'https://env.example' });
  });

  it('falls back to .dev.vars, then to the localhost default', () => {
    expect(
      resolveConfig({}, { FEEDBACK_TOKEN: 'file-token', FEEDBACK_URL: 'https://file.example' }),
    ).toEqual({ token: 'file-token', endpoint: 'https://file.example' });
    expect(resolveConfig({}, {})).toEqual({ token: undefined, endpoint: DEFAULT_ENDPOINT });
  });
});

/**
 * Report text is written by whoever tapped the button, and this CLI emits real
 * ANSI escapes of its own through `dim()`. Without stripping, a body carrying
 * escape sequences is replayed straight into the operator's terminal, where it
 * can erase lines, overwrite the report above it, or paint a fake status.
 *
 * Pre-existing; found while adding `subject` in M14 and fixed there because
 * `subject` renders on the header line, which gets scanned rather than read.
 * Built from a char code so this file contains no literal control characters.
 */
describe('terminal safety', () => {
  const ESC = String.fromCharCode(27);
  const NASTY = `${ESC}[2J${ESC}[31mFIXED${ESC}[0m`;

  beforeEach(async () => {
    await register('demo', 'https://demo.example');
  });

  it('strips escape sequences from every reporter-controlled field', async () => {
    await seed({
      id: 'r1',
      app: 'demo',
      status: 'new',
      body: `before ${NASTY} after`,
      subject: NASTY,
      email: `someone${NASTY}@example.com`,
      userAgent: NASTY,
      kind: 'recommend',
    });

    const text = (await run([], deps())).out.join('\n');

    /* `dim()` still emits its own escapes when colour is on; this run has
       colour off, so any escape left in the output came from the data. */
    expect(text).not.toContain(ESC);
    /* And the words survive — stripping must not eat the report. */
    expect(text).toContain('before');
    expect(text).toContain('after');
  });

  it('shows the kind and the subject on a report', async () => {
    await seed({
      id: 'r2',
      app: 'demo',
      status: 'new',
      kind: 'recommend',
      subject: 'Exampleland',
      body: 'add the Example Market',
    });

    const text = (await run([], deps())).out.join('\n');
    expect(text).toContain('recommend');
    expect(text).toContain('about Exampleland');
  });
});
