import { env } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { quoteLiteral, run, type Deps, type Target } from '../scripts/lib/register-app.ts';
import { lookupActiveApp } from '../src/lib/apps.ts';

/**
 * `npm run register`'s core, driven end to end: argument parsing → validation →
 * the SQL it actually builds → real D1, with the real migrations applied.
 *
 * `exec` is the seam. In the shell it spawns `wrangler d1 execute`; here it
 * runs the very same string against the pool's database, so the statements are
 * exercised against SQLite rather than compared to a fixture of themselves.
 * That matters more here than anywhere else in this repo: `wrangler d1 execute
 * --command` takes no bound parameters, so these statements carry their values
 * as literals and the quoting is load-bearing.
 */

const NOW = Date.parse('2026-08-22T10:00:00Z');

interface Harness {
  deps: Deps;
  /** Every target `run` asked for, in order — a `--remote` that writes local is the bug. */
  targets: Target[];
}

function harness(now = NOW): Harness {
  const targets: Target[] = [];
  return {
    targets,
    deps: {
      now,
      exec: async (statement, target) => {
        targets.push(target);
        const { results } = await env.DB.prepare(statement).all();
        return results as Record<string, unknown>[];
      },
    },
  };
}

const throwingExec = (() => {
  throw new Error('run() must not touch the database when validation fails');
}) as Deps['exec'];

async function seedApp(id: string, origin: string, disabledAt: number | null = null) {
  await env.DB.prepare('INSERT INTO apps (id, origin, created_at, disabled_at) VALUES (?, ?, ?, ?)')
    .bind(id, origin, NOW, disabledAt)
    .run();
}

async function originOf(id: string): Promise<string | undefined> {
  const row = await env.DB.prepare('SELECT origin FROM apps WHERE id = ?')
    .bind(id)
    .first<{ origin: string }>();
  return row?.origin;
}

beforeEach(async () => {
  await env.DB.prepare('DELETE FROM reports').run();
  await env.DB.prepare('DELETE FROM apps').run();
});

describe('registering an app', () => {
  it('writes a row the Worker then accepts reports for', async () => {
    const { deps } = harness();

    const result = await run(['example-app', 'https://travel.example'], deps);

    expect(result.code).toBe(0);
    expect(result.err).toEqual([]);

    // The assertion that matters: the Worker's own lookup finds what the CLI
    // wrote. A row this function cannot read is not a registration.
    const app = await lookupActiveApp(env.DB, 'example-app');
    expect(app).toMatchObject({ id: 'example-app', origin: 'https://travel.example' });
    expect(app?.createdAt).toBe(NOW);
  });

  it('confirms what it wrote, and names the database it wrote to', async () => {
    const { deps } = harness();

    const result = await run(['example-app', 'https://travel.example'], deps);

    expect(result.out.join('\n')).toContain('example-app');
    expect(result.out.join('\n')).toContain('https://travel.example');
    expect(result.out.join('\n')).toContain('local');
  });

  it('stores the canonical origin, not what was typed', async () => {
    const { deps } = harness();

    // A trailing slash and a default port are how a browser's address bar
    // writes an origin, so both are accepted and canonicalised rather than
    // refused. Anything past the slash is a different matter — see below.
    await run(['example-app', 'https://Travel.Example:443/'], deps);

    expect(await originOf('example-app')).toBe('https://travel.example');
  });

  /**
   * The bug this exists for, verbatim: a git clone URL was passed instead of
   * the served origin, and `normalizeOrigin` reduced it to `https://github.com`
   * — which authorises every page on github.com and refuses the real site.
   *
   * Silently discarding a path is right for the Worker, which only ever sees
   * `Origin` headers that cannot have one. It is wrong for a human typing an
   * argument, so the guard lives here and not in `src/lib/apps.ts`.
   */
  it('refuses a URL carrying a path, naming the origin it would have registered', async () => {
    const result = await run(['example-app', 'https://github.com/example-owner/example-app.git'], {
      now: NOW,
      exec: throwingExec,
    });

    expect(result.code).toBe(1);
    expect(result.err.join('\n')).toContain('more than an origin');
    expect(result.err.join('\n')).toContain('https://github.com');
    expect(result.out).toEqual([]);
  });

  it.each([
    ['https://app.example/trips', 'a path'],
    ['https://app.example?x=1', 'a query'],
    ['https://app.example#top', 'a fragment'],
    ['https://user:pw@example.com', 'credentials'],
  ])('refuses %j (%s)', async (origin) => {
    const result = await run(['demo', origin], { now: NOW, exec: throwingExec });

    expect(result.code).toBe(1);
    expect(result.err.join('\n')).toContain('more than an origin');
  });

  it('sends every statement to the remote database when asked', async () => {
    const { deps, targets } = harness();

    const result = await run(['example-app', 'https://travel.example', '--remote'], deps);

    expect(result.code).toBe(0);
    expect(targets.length).toBeGreaterThan(0);
    expect([...new Set(targets)]).toEqual(['remote']);
    expect(result.out.join('\n')).toContain('remote');
  });

  it('defaults to the local database, so a bare run cannot touch production', async () => {
    const { deps, targets } = harness();

    await run(['example-app', 'https://travel.example'], deps);

    expect([...new Set(targets)]).toEqual(['local']);
  });

  /**
   * `new URL("https://a'b.example").origin` keeps the apostrophe — checked, not
   * assumed — and `%27` is decoded into one. With no bound parameters available
   * this is the input that tells correct quoting from a syntax error, so it is
   * the one test here that would go red if `quoteLiteral` were dropped.
   */
  it('quotes an origin containing a single quote, so it lands as data', async () => {
    const { deps } = harness();
    await seedApp('other', 'https://other.example');

    const result = await run(['quoted', "https://a'b.example"], deps);

    expect(result.code).toBe(0);
    expect(await originOf('quoted')).toBe("https://a'b.example");
    // The neighbouring row is still there: nothing ran as a second statement.
    expect(await originOf('other')).toBe('https://other.example');
  });

  it('refuses an id that is already registered, and says what it is registered for', async () => {
    const { deps } = harness();
    await seedApp('example-app', 'https://travel.example');

    const result = await run(['example-app', 'https://moved.example'], deps);

    expect(result.code).toBe(1);
    expect(result.err.join('\n')).toContain('already registered');
    expect(result.err.join('\n')).toContain('https://travel.example');
    // The origin is never changed in place by a plain register.
    expect(await originOf('example-app')).toBe('https://travel.example');
  });

  it('refuses an id that is registered but disabled, rather than silently re-adding it', async () => {
    const { deps } = harness();
    await seedApp('retired', 'https://retired.example', NOW);

    const result = await run(['retired', 'https://retired.example'], deps);

    expect(result.code).toBe(1);
    expect(result.err.join('\n')).toContain('already registered');
  });
});

describe('validation, before the database is touched', () => {
  it.each([
    [['Example-App', 'https://travel.example'], 'not a valid app id'],
    [["a'; DROP TABLE apps; --", 'https://travel.example'], 'not a valid app id'],
    [['example-app', 'travel.example'], 'not an origin'],
    [['example-app', 'file:///etc/passwd'], 'not an origin'],
    [['example-app', 'null'], 'not an origin'],
  ])('rejects %j', async (argv, expected) => {
    const result = await run(argv, { now: NOW, exec: throwingExec });

    expect(result.code).toBe(1);
    expect(result.err.join('\n')).toContain(expected);
    expect(result.out).toEqual([]);
  });

  it.each([
    [[], 'usage'],
    [['example-app'], 'usage'],
    [['example-app', 'https://travel.example', 'extra'], 'usage'],
    [['--bogus'], 'unknown flag --bogus'],
    [['--list', 'example-app'], 'usage'],
  ])('rejects %j', async (argv, expected) => {
    const result = await run(argv, { now: NOW, exec: throwingExec });

    expect(result.code).toBe(1);
    expect(result.err.join('\n')).toContain(expected);
    expect(result.out).toEqual([]);
  });
});

describe('--list', () => {
  it('shows every app, oldest first, and marks the disabled ones', async () => {
    const { deps } = harness();
    await seedApp('example-app', 'https://travel.example');
    await env.DB.prepare('UPDATE apps SET created_at = ? WHERE id = ?')
      .bind(NOW - 86_400_000, 'example-app')
      .run();
    await seedApp('retired', 'https://retired.example', NOW);

    const result = await run(['--list'], deps);
    const text = result.out.join('\n');

    expect(result.code).toBe(0);
    expect(result.out[0]).toBe('apps · 2 registered · local');
    expect(text.indexOf('example-app')).toBeLessThan(text.indexOf('retired'));
    expect(text).toContain('https://travel.example');
    expect(text).toContain('disabled');
    // Only the retired one is marked; the live app's line carries no such word.
    expect(result.out.find((line) => line.includes('example-app'))).not.toContain('disabled');
  });

  it('says so plainly when nothing is registered', async () => {
    const { deps } = harness();

    const result = await run(['--list'], deps);

    expect(result.code).toBe(0);
    expect(result.out).toEqual(['apps · nothing registered · local']);
  });

  it('reads the remote database when asked', async () => {
    const { deps, targets } = harness();

    const result = await run(['--list', '--remote'], deps);

    expect(result.out[0]).toBe('apps · nothing registered · remote');
    expect([...new Set(targets)]).toEqual(['remote']);
  });
});

describe('quoteLiteral', () => {
  it('doubles single quotes and wraps the result', () => {
    expect(quoteLiteral('https://app.example')).toBe("'https://app.example'");
    expect(quoteLiteral("a'b")).toBe("'a''b'");
    expect(quoteLiteral("';--")).toBe("''';--'");
  });
});
