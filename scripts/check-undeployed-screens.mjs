#!/usr/bin/env node
/**
 * A screen change waits off the deployed branch for at most two days.
 *
 * Screen fixes can sit merged on a release branch and undeployed for days while
 * nothing counts them. This check counts them. It is a copy of a script used
 * across several repos, with the screen paths read from configuration.
 *
 * A screen change is a commit that touches a file a reader sees through. Each
 * repo names those paths: an entry ending in `/` is a folder, any other entry
 * is one file. A test file never counts. A commit on HEAD and not on `base`
 * is waiting, because `base` is what is deployed.
 *
 * It answers from the clock, so it is never a gate step (a
 * check bound to a wall clock fails on a busy runner). The
 * owner runs it from a session-start hook in any repo that holds a copy; that
 * hook is optional tooling and not part of this repo.
 *
 * Settings, from doctor.config.json under `screens`:
 *   paths   the screen paths. Required, unless `none` is set.
 *   exclude paths inside `paths` that are not screens, in the same form. A
 *           help or guide folder inside src/ is a document, so a repo keeps
 *           src/components/ and drops that one folder.
 *           Default none.
 *   base    the deployed branch. Default origin/main.
 *   days    the limit in days. Default 2.
 *   none    a reason this repo has no screens. The check then says so and
 *           exits 0, so a repo holding the canonical copy is quiet.
 *
 * Usage: node scripts/check-undeployed-screens.mjs [--path <p>]... [--exclude <p>]... [--base <ref>] [--days <n>] [--now <unix seconds>]
 * A `--path` replaces the configured paths, and an `--exclude` the configured
 * excludes. Exit 0 within the limit, 1 over
 * it, 2 on a usage, configuration or git error.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const isTest = (f) => /\.(test|spec)\.[cm]?[jt]sx?$/.test(f);
const under = (f) => (p) => (p.endsWith('/') ? f.startsWith(p) : f === p);
export const isScreenFile =
  (paths, exclude = []) =>
  (f) =>
    !isTest(f) && paths.some(under(f)) && !exclude.some(under(f));

/** Parses `git log --format=@%H %ct --name-only` into commits with their files. */
export function parseLog(text) {
  const commits = [];
  for (const line of text.split('\n')) {
    if (line.startsWith('@')) {
      const [sha, ct] = line.slice(1).split(' ');
      commits.push({ sha, time: Number(ct), files: [] });
    } else if (line.trim() !== '' && commits.length > 0) {
      commits[commits.length - 1].files.push(line.trim());
    }
  }
  return commits;
}

/** The verdict for a list of commits: the screen commits, the oldest one's age in days, and whether it is over. */
export function judge(commits, paths, nowSeconds, days, exclude = []) {
  const screen = commits.filter((c) => c.files.some(isScreenFile(paths, exclude)));
  if (screen.length === 0)
    return { examined: commits.length, screen: 0, oldestDays: 0, over: false, oldest: null };
  const oldest = screen.reduce((a, b) => (b.time < a.time ? b : a));
  const oldestDays = (nowSeconds - oldest.time) / 86400;
  return {
    examined: commits.length,
    screen: screen.length,
    oldestDays,
    over: oldestDays > days,
    oldest,
  };
}

/** The `screens` settings, or an error naming what is missing. */
export function settings(configText) {
  const own = configText === null ? undefined : JSON.parse(configText).screens;
  if (own === undefined)
    return {
      error:
        'doctor.config.json has no `screens` key. Name the screen paths there, or pass --path.',
    };
  if (typeof own.none === 'string') return { none: own.none };
  if (!Array.isArray(own.paths) || own.paths.length === 0) {
    return {
      error:
        '`screens.paths` in doctor.config.json is missing or empty, so the check would examine nothing.',
    };
  }
  if (own.exclude !== undefined && !Array.isArray(own.exclude)) {
    return { error: '`screens.exclude` in doctor.config.json must be a list of paths.' };
  }
  return {
    paths: own.paths,
    exclude: own.exclude ?? [],
    base: own.base ?? 'origin/main',
    days: own.days ?? 2,
  };
}

function main(argv, cwd) {
  const arg = (name) => {
    const i = argv.indexOf(name);
    return i === -1 ? undefined : argv[i + 1];
  };
  const flagList = (name) =>
    argv.flatMap((a, i) => (a === name && argv[i + 1] !== undefined ? [argv[i + 1]] : []));
  const flagPaths = flagList('--path');
  const flagExclude = flagList('--exclude');
  let s;
  if (flagPaths.length > 0) {
    s = { paths: flagPaths, exclude: [], base: 'origin/main', days: 2 };
  } else {
    const cfg = join(cwd, 'doctor.config.json');
    try {
      s = settings(existsSync(cfg) ? readFileSync(cfg, 'utf8') : null);
    } catch (e) {
      s = { error: `doctor.config.json does not parse: ${e.message}` };
    }
  }
  if (s.none !== undefined) {
    console.log(`check-undeployed-screens: this repo declares no screens: ${s.none}`);
    return 0;
  }
  if (s.error) {
    console.error(`check-undeployed-screens: ${s.error}`);
    return 2;
  }
  const exclude = flagExclude.length > 0 ? flagExclude : s.exclude;
  const base = arg('--base') ?? s.base;
  const days = Number(arg('--days') ?? s.days);
  const now = Number(arg('--now') ?? String(Math.floor(Date.now() / 1000)));
  if (!Number.isFinite(days) || !Number.isFinite(now)) {
    console.error('check-undeployed-screens: --days and --now take numbers.');
    return 2;
  }
  let log;
  try {
    execFileSync('git', ['rev-parse', '--verify', '--quiet', base], { cwd, stdio: 'ignore' });
    log = execFileSync(
      'git',
      ['log', '--no-merges', '--format=@%H %ct', '--name-only', `${base}..HEAD`],
      { cwd, encoding: 'utf8' },
    );
  } catch {
    console.error(
      `check-undeployed-screens: cannot read ${base}..HEAD. Fetch first, or pass --base.`,
    );
    return 2;
  }
  const v = judge(parseLog(log), s.paths, now, days, exclude);
  const head = `check-undeployed-screens: examined ${v.examined} commit(s) on HEAD and not on ${base}, ${v.screen} change(s) a screen.`;
  if (!v.over) {
    console.log(
      v.screen === 0
        ? `${head} OK.`
        : `${head} OK: the oldest waited ${v.oldestDays.toFixed(1)} day(s), within ${days}.`,
    );
    return 0;
  }
  console.log(head);
  console.log(
    `\x1b[31mOVER: a screen change waited ${v.oldestDays.toFixed(1)} day(s) undeployed (limit ${days}): ${v.oldest.sha.slice(0, 8)}.\x1b[0m`,
  );
  console.log('Deploy it, or say in the start note why it waits. What is deployed is the measure.');
  return 1;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  process.exit(main(process.argv.slice(2), process.cwd()));
}
