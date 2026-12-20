/**
 * CANONICAL: example-app, scripts/check-toolchain.ts
 * CANONICAL-SHA256: 7a118ed3120005906a3105b7ea3b10c1fc5b7ac482983d5b272a3f5108526ab5
 * VENDORED: 2026-08-31. Verified byte-identical to canonical on 2026-09-17 by
 * `diff <your example-app checkout>/scripts/check-toolchain.ts scripts/check-toolchain.ts`.
 *
 * The hash above is of the CANONICAL file, not of this one — this copy carries
 * a header the original does not, so the two cannot hash alike. Re-verify by
 * hashing canonical and comparing to the line above; drift is only ever fixed
 * by re-copying and re-recording both.
 *
 * It is a copy rather than a reference because CI has no plugin cache: a check
 * that resolves a tool through `$HOME` finds nothing there, reports that it
 * could not determine anything, and degrades to not gating — correctly, and
 * invisibly. A vendored copy is what a fresh clone has.
 *
 * Asserts that `typescript` resolves to exactly one version across the whole
 * dependency tree, and that npm reports no unmet-peer problems.
 *
 * `npm ls`'s own peer resolution can be bypassed — `overrides`, `--force`,
 * `--legacy-peer-deps` — and a second hoisted copy is invisible in daily use.
 * Either leaves the gate typechecking or linting with a compiler nobody
 * chose. This is what v15 exists to prevent recurring: `typescript`'s own
 * `latest` tag is a major version that silently drops gate steps in tools
 * that consume it through a plugin/language-service API rather than failing
 * loudly — see `DECISIONS.md`, "TypeScript 6.0.3, not 7.0.2."
 *
 * Portable by design — no repo-specific paths, no hard-coded consumer list.
 * Consumers are discovered by scanning installed packages for a
 * `peerDependencies.typescript` entry, so the same script runs unmodified in
 * every repo that has `typescript` in its tree.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

// import.meta.dirname rather than fileURLToPath(new URL(...)): the latter's
// global `URL` type collides with feedback's Workers runtime types when this
// script is ported there — confirmed by running it in both repos.
const ROOT = join(import.meta.dirname, '..');
const NODE_MODULES = join(ROOT, 'node_modules');

type LsNode = { version?: string; dependencies?: Record<string, LsNode> };
type LsTree = { problems?: string[]; dependencies?: Record<string, LsNode> };

function readLsTree(): LsTree {
  let stdout: string;
  try {
    stdout = execFileSync('npm', ['ls', 'typescript', '--json'], { cwd: ROOT, encoding: 'utf8' });
  } catch (err) {
    // npm ls exits non-zero on unmet peers/problems too — the JSON on stdout
    // is what we actually want, so read it from the error rather than bail.
    const e = err as { stdout?: string };
    stdout = e.stdout ?? '{}';
  }
  return JSON.parse(stdout) as LsTree;
}

function collectVersions(tree: LsTree): Set<string> {
  const versions = new Set<string>();
  function walk(node: LsNode | undefined) {
    if (!node?.dependencies) return;
    for (const [name, dep] of Object.entries(node.dependencies)) {
      if (name === 'typescript' && dep.version) versions.add(dep.version);
      walk(dep);
    }
  }
  walk(tree);
  return versions;
}

type Consumer = { name: string; version: string; peerRange: string };

function findConsumers(): Consumer[] {
  const consumers: Consumer[] = [];

  function checkPackageDir(dir: string, name: string) {
    const pkgJsonPath = join(dir, 'package.json');
    let pkg: { version?: string; peerDependencies?: Record<string, string> };
    try {
      pkg = JSON.parse(readFileSync(pkgJsonPath, 'utf8'));
    } catch {
      return; // not a real installed package directory
    }
    const peerRange = pkg.peerDependencies?.typescript;
    if (peerRange && pkg.version) {
      consumers.push({ name, version: pkg.version, peerRange });
    }
  }

  let entries: string[];
  try {
    entries = readdirSync(NODE_MODULES);
  } catch {
    return consumers;
  }

  for (const entry of entries) {
    if (entry.startsWith('.')) continue;
    const entryPath = join(NODE_MODULES, entry);
    if (!statSync(entryPath).isDirectory()) continue;
    if (entry.startsWith('@')) {
      for (const scoped of readdirSync(entryPath)) {
        const scopedPath = join(entryPath, scoped);
        if (statSync(scopedPath).isDirectory()) checkPackageDir(scopedPath, `${entry}/${scoped}`);
      }
    } else {
      checkPackageDir(entryPath, entry);
    }
  }

  return consumers.sort((a, b) => a.name.localeCompare(b.name));
}

const tree = readLsTree();
const problems: string[] = [];

if (tree.problems && tree.problems.length > 0) {
  problems.push(...tree.problems.map((p) => `npm reports an unmet peer/version problem: ${p}`));
}

const versions = collectVersions(tree);
if (versions.size === 0) {
  problems.push('typescript was not found anywhere in the dependency tree');
} else if (versions.size > 1) {
  problems.push(`multiple typescript versions resolved: ${[...versions].sort().join(', ')}`);
}

if (problems.length > 0) {
  console.error(`✗ ${problems.length} toolchain problem(s):\n`);
  for (const problem of problems) console.error(`  - ${problem}`);
  process.exitCode = 1;
} else {
  const resolved = [...versions][0];
  const consumers = findConsumers();
  console.log(`✓ typescript ${resolved}, one resolved copy across ${consumers.length} consumer(s)`);
  for (const c of consumers) {
    console.log(`  ${c.name}@${c.version} requires typescript ${c.peerRange}`);
  }
}
