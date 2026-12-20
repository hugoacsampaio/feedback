/**
 * `npm run register` — the pure core.
 *
 * Same split as `scripts/lib/bugs.ts`, for the same reason: everything that
 * decides *what* happens lives here and is tested against a real D1, and the
 * shell only decides *how the statement reaches a database*.
 *
 * The seam is `exec`. `scripts/register-app.ts` implements it by spawning
 * `wrangler d1 execute`; `test/register-app.test.ts` implements it against the
 * vitest pool's own D1, with the real migrations applied.
 *
 * `wrangler d1 execute --command` takes no bound parameters — checked against
 * the installed copy's `--help`, which offers only `--command` and `--file`.
 * Every value below therefore travels as a SQL literal, which is why
 * `quoteLiteral` exists and why it has a test that can fail: a canonical origin
 * really can contain an apostrophe (`new URL("https://a'b.example").origin`
 * keeps it, and `%27` is decoded into one), so this is not a hypothetical.
 */

import { isValidAppId, isValidAppRepo, normalizeOrigin } from '../../src/lib/apps.ts';

/** Which database a statement is aimed at — `wrangler d1 execute`'s two modes. */
export type Target = 'local' | 'remote';

export interface Deps {
  /** Runs one statement and returns its rows. Rejects if the statement fails. */
  exec: (statement: string, target: Target) => Promise<Record<string, unknown>[]>;
  /** Injected rather than read from `Date.now()`, so `created_at` is assertable. */
  now: number;
}

export interface Result {
  code: number;
  out: string[];
  err: string[];
}

const USAGE =
  'usage: register <id> <origin> [--repo <owner/name>] [--remote]\n' +
  '       register --set-repo <id> <owner/name> [--remote]\n' +
  '       register --list [--remote]';

/**
 * A SQL string literal. Doubling the quote is SQLite's own escape, and it is
 * the only escape needed inside a `'…'` literal — there is no backslash
 * convention to get wrong.
 */
export function quoteLiteral(value: string): string {
  return `'${value.replace(/'/g, "''")}'`;
}

/**
 * Whether the input says more than an origin does.
 *
 * `normalizeOrigin` discards paths, and that is correct where it is used: the
 * Worker compares `Origin` headers, which cannot carry one. A human typing an
 * argument is the opposite case — a path means they meant something else, and
 * silently keeping the first two thirds of it is how a git clone URL registered
 * `https://github.com` as an app's trusted origin. So the guard is here, in the
 * CLI, and `src/lib/apps.ts` keeps its contract unchanged.
 *
 * A bare trailing slash and a default port are not "more": they are how an
 * address bar writes an origin, and refusing them would be pedantry.
 */
function carriesMoreThanOrigin(value: string): boolean {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false; // not a URL at all — `normalizeOrigin` already refused it
  }
  return (
    (url.pathname !== '' && url.pathname !== '/') ||
    url.search !== '' ||
    url.hash !== '' ||
    url.username !== '' ||
    url.password !== ''
  );
}

type ParsedArgs =
  | { kind: 'register'; id: string; origin: string; repo: string | null; target: Target }
  | { kind: 'set-repo'; id: string; repo: string; target: Target }
  | { kind: 'list'; target: Target }
  | { kind: 'error'; message: string };

/** Shared by `--repo` and `--set-repo`, so the two cannot drift apart. */
function repoError(value: string): string {
  return (
    `${JSON.stringify(value)} is not a repository — it must be owner/name, as GitHub writes it\n` +
    'Not a URL, and not a path: this becomes the --repo argument to `gh issue create`.'
  );
}

function parseArgs(argv: string[]): ParsedArgs {
  // Local unless asked otherwise. The same reasoning as `FEEDBACK_URL`
  // defaulting to localhost, plus one this CLI adds: it writes. A bare run
  // that reached production would be the expensive kind of typo.
  let target: Target = 'local';
  let list = false;
  let setRepo = false;
  let repo: string | null = null;
  const positional: string[] = [];

  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token === undefined) break;
    if (token === '--remote') {
      target = 'remote';
    } else if (token === '--local') {
      target = 'local';
    } else if (token === '--list') {
      list = true;
    } else if (token === '--set-repo') {
      setRepo = true;
    } else if (token === '--repo') {
      const value = argv[i + 1];
      if (value === undefined || value.startsWith('--')) {
        return { kind: 'error', message: `--repo requires a value\n${USAGE}` };
      }
      repo = value;
      i += 1;
    } else if (token.startsWith('--')) {
      return { kind: 'error', message: `unknown flag ${token}\n${USAGE}` };
    } else {
      positional.push(token);
    }
  }

  if (setRepo) {
    if (list)
      return { kind: 'error', message: `--set-repo cannot be combined with --list\n${USAGE}` };
    if (repo !== null) {
      return {
        kind: 'error',
        message: `--set-repo takes the repository as its second argument, not --repo\n${USAGE}`,
      };
    }
    const [id, value] = positional;
    if (id === undefined || value === undefined || positional.length > 2) {
      return { kind: 'error', message: USAGE };
    }
    if (!isValidAppId(id)) {
      return { kind: 'error', message: `${JSON.stringify(id)} is not a valid app id` };
    }
    if (!isValidAppRepo(value)) return { kind: 'error', message: repoError(value) };
    return { kind: 'set-repo', id, repo: value, target };
  }

  if (repo !== null && !isValidAppRepo(repo)) {
    return { kind: 'error', message: repoError(repo) };
  }

  if (list) {
    if (positional.length > 0) {
      return { kind: 'error', message: `--list takes no arguments\n${USAGE}` };
    }
    return { kind: 'list', target };
  }

  const id = positional[0];
  const origin = positional[1];
  if (id === undefined || origin === undefined || positional.length > 2) {
    return { kind: 'error', message: USAGE };
  }

  // Both checks reuse the Worker's own functions rather than restating them.
  // An id this rejects is one `lookupActiveApp` could never find again, and an
  // origin this rejects is one `originAllows` would fail closed on — so the
  // registry cannot be given a row that only looks registered.
  if (!isValidAppId(id)) {
    return {
      kind: 'error',
      message: `${JSON.stringify(id)} is not a valid app id — lowercase letters, digits and hyphens, up to 64 characters`,
    };
  }

  const canonical = normalizeOrigin(origin);
  if (canonical === null) {
    return {
      kind: 'error',
      message: `${JSON.stringify(origin)} is not an origin — try https://app.example`,
    };
  }

  if (carriesMoreThanOrigin(origin)) {
    return {
      kind: 'error',
      message:
        `${JSON.stringify(origin)} is more than an origin — it would register ${canonical}\n` +
        'Pass the origin the app is served from to a browser, with nothing after the host.',
    };
  }

  return { kind: 'register', id, origin: canonical, repo, target };
}

function text(value: unknown): string {
  return typeof value === 'string' ? value : String(value);
}

async function registerApp(
  deps: Deps,
  id: string,
  origin: string,
  repo: string | null,
  target: Target,
): Promise<Result> {
  // Deliberately not filtered by `disabled_at`: a retired app still owns its
  // id, and its reports still reference it. Re-registering over the top would
  // quietly reopen a row somebody closed on purpose.
  const existing = await deps.exec(
    `SELECT origin FROM apps WHERE id = ${quoteLiteral(id)}`,
    target,
  );

  const row = existing[0];
  if (row !== undefined) {
    return {
      code: 1,
      out: [],
      err: [`${id} is already registered for ${text(row['origin'])}`],
    };
  }

  // The PRIMARY KEY is the actual guarantee — the check above only buys a
  // readable message. Two operators racing get a constraint error, which is
  // ugly and correct, rather than a second row.
  await deps.exec(
    `INSERT INTO apps (id, origin, repo, created_at) VALUES (${quoteLiteral(id)}, ${quoteLiteral(origin)}, ${repo === null ? 'NULL' : quoteLiteral(repo)}, ${Math.trunc(deps.now)})`,
    target,
  );

  // The origin echoed back is the canonical one, so a registration that
  // silently lowercased a hostname says so on the line that confirms it.
  const out = [`registered ${id}  ${origin}  (${target})`];
  // Said out loud rather than left blank. An app with no repository cannot be
  // filed from `npm run bugs --file`, and finding that out at the moment you
  // want to file is worse than being told now.
  out.push(
    repo === null
      ? `${id} has no repository — set one with: register --set-repo ${id} <owner/name>`
      : `work for ${id} is tracked in ${repo}`,
  );
  return { code: 0, out, err: [] };
}

async function setRepo(deps: Deps, id: string, repo: string, target: Target): Promise<Result> {
  // UPDATE ... RETURNING, so "no such app" and "updated" are one statement and
  // one round trip — the same reasoning as `patchReport` in the Worker.
  const rows = await deps.exec(
    `UPDATE apps SET repo = ${quoteLiteral(repo)} WHERE id = ${quoteLiteral(id)} RETURNING id`,
    target,
  );
  if (rows.length === 0) {
    return { code: 1, out: [], err: [`${id} is not registered (${target})`] };
  }
  return { code: 0, out: [`${id} now files into ${repo}  (${target})`], err: [] };
}

async function listApps(deps: Deps, target: Target): Promise<Result> {
  const rows = await deps.exec(
    'SELECT id, origin, repo, created_at, disabled_at FROM apps ORDER BY created_at, id',
    target,
  );

  // The target is named on every run, in both branches. An empty list read
  // from the wrong database looks exactly like an empty registry, which is the
  // same trap `npm run bugs` prints its endpoint to avoid.
  if (rows.length === 0) {
    return { code: 0, out: [`apps · nothing registered · ${target}`], err: [] };
  }

  const apps = rows.map((row) => ({
    id: text(row['id']),
    origin: text(row['origin']),
    repo: row['repo'] === null || row['repo'] === undefined ? null : text(row['repo']),
    createdAt: Number(row['created_at']),
    disabled: row['disabled_at'] !== null && row['disabled_at'] !== undefined,
  }));

  const idWidth = Math.max(...apps.map((app) => app.id.length));
  const originWidth = Math.max(...apps.map((app) => app.origin.length));
  const repoWidth = Math.max(...apps.map((app) => (app.repo ?? '—').length));

  const out = [`apps · ${apps.length} registered · ${target}`];
  for (const app of apps) {
    const date = new Date(app.createdAt).toISOString().slice(0, 10);
    // An unset repository renders as a dash rather than a blank, because a
    // blank column reads as "the list is cut off" rather than "nothing here".
    const line =
      `${app.id.padEnd(idWidth)}  ${app.origin.padEnd(originWidth)}  ` +
      `${(app.repo ?? '—').padEnd(repoWidth)}  ${date}`;
    out.push(app.disabled ? `${line}  disabled` : line);
  }
  return { code: 0, out, err: [] };
}

export async function run(argv: string[], deps: Deps): Promise<Result> {
  const parsed = parseArgs(argv);
  if (parsed.kind === 'error') return { code: 1, out: [], err: [parsed.message] };
  if (parsed.kind === 'list') return listApps(deps, parsed.target);
  if (parsed.kind === 'set-repo') return setRepo(deps, parsed.id, parsed.repo, parsed.target);
  return registerApp(deps, parsed.id, parsed.origin, parsed.repo, parsed.target);
}
