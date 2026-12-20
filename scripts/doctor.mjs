#!/usr/bin/env node
// check-private:allow-file (this script reads the owner's optional global rules folder)
/**
 * The documentation doctor: twelve checks over a repo's documents, run by
 * `npm run doctor`, outside the repo's gate.
 *
 * ── Why it exists, and why it is outside the gate ──────────────────────────
 *
 * Every rule about the documents should be enforced rather than described.
 * It began as ten checks in another repo, and D11 later became a gate, with D13
 * and D14 added. It stays outside the gate
 * because D6, D7 and D14 read `~/.claude/` (the owner's optional global rules folder), and D11 reads the sibling repos,
 * and CI has neither: inside a gate those would take their degrade-loudly path
 * on every run.
 *
 * ── The checks ─────────────────────────────────────────────────────────────
 *
 *   D2   a `§ *Heading*` (or `§ _Heading_`) reference resolves to exactly one heading, not superseded
 *   D6   no heading or bold rule line in `CLAUDE.md` restates a global one word for word (near misses reported)
 *   D7   always-loaded size (`CLAUDE.md`, the rules with no `paths:`, `MEMORY.md` and the
 *        SessionStart output) stays under `alwaysLoaded.maxKiB`, 16 unless configured
 *   D8   `CLAUDE.md`'s injected lines, reported against `CLAUDE_MD_TARGET`
 *   D9   a stated gate position (`is step N of <gate>`) and a stated
 *        not-in-the-gate command match `package.json`
 *   D10  every tracked `*.md` is reachable from `CLAUDE.md`
 *   D11  this repo fills every slot its profile requires, and every root `*.md`
 *        fills a slot; the sibling repos' gaps are reported beside it
 *   D12  front matter present, not older than its slot allows, and not newer
 *        than the file's last commit
 *   D13  audit retention: a report whose confirmed findings all carry an
 *        Outcome line, and which is not among the newest three, has moved to
 *        the archive; and nothing in the archive has a finding still open
 *   D14  every path a global rule file cites resolves
 *   D16  a claim one passage retracted is not still asserted elsewhere in it
 *   D17  every check above detects its own planted defect, so a zero is proven
 *
 * D8 reports and never fails. Every other check exits 1 naming the file,
 * the line and what was wrong.
 *
 * ── Not here, and why ──────────────────────────────────────────────────────
 *
 *   D1   every path resolves        belongs in a repo's own gate, not here
 *   D4   every gated path named     belongs in a repo's own gate, not here
 *   D3   slots per repo profile     absorbed into D11
 *   D5   template-version markers   CUT: the templates no longer exist here
 *   D15  one cadence, one reader    CUT: judgement, no mechanism
 *
 * **D14 is a reused id.** It first named "hand-written figures recomputed",
 * which was cut because the figures went stale faster than a check could catch
 * them and the remedy is stating fewer figures. C9 gave the free id to the
 * global-path check.
 *
 * D6 fails only on normalised-exact restatement and reports near misses as
 * advisory, because a first re-derivation that matched exact phrasings produced
 * three false zeroes: the rules travel in different words.
 *
 * ── Running it on a repo ───────────────────────────────────────────────────
 *
 *   node scripts/doctor.mjs [--root <repo>] [--repos <dir>] [--only D11,D13]
 *
 * `--root` is the repo examined (default: the working directory). `--repos` is
 * the directory holding the sibling repos D11 reports on and D14 resolves
 * against: the flag, then `DOCTOR_REPOS`, then `reposRoot` in the repo's
 * `doctor.config.json`, then the parent of `--root`. Nothing assumes a fixed folder.
 * In a git worktree, the repo's name and that parent come from its main
 * checkout, so a worktree is the same repo to every check.
 *
 * `doctor.config.json`, optional, at the repo root, holds what differs per repo:
 *
 *   gateScript    the package.json script D9 reads (default `check:fast` when it
 *                 exists, else `check`)
 *   noFrontMatter [[pattern, why], …] tracked documents D12 exempts, each with
 *                 its reason; dated audit reports are exempt everywhere
 *   audits        the audit report directory (default `docs/audits`)
 *   auditArchive  where a closed report moves (default `<audits>/archive`)
 *   reposRoot     as above, relative to the repo
 *   alwaysLoaded  `{ "maxKiB": 16 }`: D7 exits 1 when the always-loaded text passes it
 *   injected      `check-injected.mjs`'s settings. D8 reports against
 *                 `injected.maxLines` when a repo sets it, so the doctor's
 *                 report and that check's failure read one figure
 *
 * The slots and the profiles are not per repo: they are `doctor-profiles.mjs`,
 * beside this file, and they are written there.
 */

import { readFileSync, existsSync, readdirSync, statSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join, dirname, basename, resolve, isAbsolute } from 'node:path';
import { homedir } from 'node:os';
import { Buffer } from 'node:buffer';
import { fileURLToPath } from 'node:url';
import { SLOTS, PROFILES, ESTATE, SLOT_BY_NAME, CLAUDE_MD_TARGET } from './doctor-profiles.mjs';

const RED = '\u001b[31m';
const GREEN = '\u001b[32m';
const YELLOW = '\u001b[33m';
const OFF = '\u001b[0m';

const PROFILE_DATA = { SLOTS, PROFILES, ESTATE, SLOT_BY_NAME };
const DATED = /^(\d{4}-\d{2}-\d{2})-[^/]+\.md$/;
const isGenerated = (text) =>
  /<!--\s*GENERATED\b|\*\*Generated\b|do not edit (by hand|this file)/i.test(text.slice(0, 2000));

// ─────────────────────────────────────────────────────────────── helpers

/**
 * What a session receives: `text` with every block-level HTML comment removed.
 *
 * Block-level means the shapes Claude Code was MEASURED stripping on
 * 2026-09-22 (a reviewing session, 14 shapes, codeword probes, 2-4 runs each):
 * a line starting `<!--` at column 0, anywhere; or indented one to three
 * spaces with a blank line (or the start of the file) above it. Each runs to
 * the first line containing `-->`. An indented comment directly under a text
 * line survives, as does one indented four spaces. **An inline comment stays.**
 * Fenced code is left alone.
 */
export function strip(text, { keepLines = false } = {}) {
  const out = [];
  // keepLines blanks a stripped line instead of dropping it, so a line number
  // read from the result is the line on disk.
  const drop = () => {
    if (keepLines) out.push('');
  };
  let fence = null;
  let inComment = false;
  let prevBlank = true;
  for (const line of text.split('\n')) {
    const wasBlank = prevBlank;
    prevBlank = line.trim() === '';
    if (inComment) {
      if (line.includes('-->')) inComment = false;
      drop();
      continue;
    }
    const f = line.match(/^ {0,3}(`{3,}|~{3,})/);
    if (fence) {
      if (f && f[1][0] === fence[0] && f[1].length >= fence.length) fence = null;
      out.push(line);
      continue;
    }
    if (f) {
      fence = f[1];
      out.push(line);
      continue;
    }
    const open = line.match(/^<!--/) || (wasBlank && line.match(/^ {1,3}<!--/));
    if (open) {
      if (!line.slice(open[0].length).includes('-->')) inComment = true;
      drop();
      continue;
    }
    out.push(line);
  }
  return out.join('\n');
}

/**
 * The keys D12 requires of every front-matter block. Exported because
 * `check-injected.mjs` keeps exactly these fields when it strips a block, so the
 * two cannot disagree about what a field is.
 */
export const FRONT_MATTER_KEYS = ['slot', 'reader', 'cadence', 'last-reviewed'];

export const nonBlank = (text) => text.split('\n').filter((l) => l.trim()).length;

/**
 * `strip()`, keeping the line count: a stripped line becomes blank, so every
 * line number reported is the line on disk.
 */
export function blankComments(text) {
  return strip(text, { keepLines: true });
}

const norm = (s) =>
  s
    .toLowerCase()
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/[`*_~]/g, '')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();

export function frontMatter(text) {
  const m = text.match(/^<!--\nfront-matter\n([\s\S]*?)\n-->$/m);
  if (!m) return null;
  const out = {};
  for (const line of m[1].split('\n')) {
    const kv = line.match(/^([\w-]+):\s*(.*)$/);
    if (kv) out[kv[1]] = kv[2].trim();
  }
  return out;
}

export function headings(text) {
  const out = [];
  let fence = false;
  text.split('\n').forEach((l, i) => {
    if (/^\s{0,3}(```|~~~)/.test(l)) fence = !fence;
    const h = !fence && l.match(/^(#{1,6})\s+(.*)$/);
    if (h) out.push({ line: i + 1, level: h[1].length, text: h[2], norm: norm(h[2]) });
  });
  return out;
}

const daysBetween = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / (24 * 60 * 60 * 1000));
const live = (ctx) =>
  [...ctx.files].filter(([, t]) => {
    const fm = frontMatter(t);
    return fm && fm.slot !== 'HISTORY';
  });
const auditDirs = (ctx) => {
  const audits = ctx.config?.audits ?? 'docs/audits';
  return { audits, archive: ctx.config?.auditArchive ?? `${audits}/archive` };
};

/** The slot a file fills: its front matter, else its name when it sits at the root. */
export function slotOf(file, text, data = PROFILE_DATA) {
  const fm = frontMatter(text ?? '');
  if (fm?.slot) return fm.slot;
  return file.includes('/') ? null : (data.SLOT_BY_NAME[file] ?? null);
}

// ─────────────────────────────────────────────────────────────── the checks

/** D2: `§ *Heading*`, optionally after a backticked file, resolves to one live heading. */
function d2(ctx) {
  const findings = [];
  let examined = 0;
  const match = (text, want) =>
    headings(text).filter((h) => h.norm === want || h.norm.startsWith(`${want} `));
  // A pointer at a global rule file names it by its `~/.claude/` path.
  const global = (name) => ctx.globals?.find((g) => g.path === name)?.text;
  const textOf = (name) => ctx.files.get(name) ?? global(name);
  for (const [file, raw] of live(ctx)) {
    const lines = blankComments(raw).split('\n');
    lines.forEach((line, i) => {
      // Prettier rewrites `*X*` to `_X_`, so both emphasis forms are read.
      for (const m of line.matchAll(
        /(?:`([^`\s]+)`\s*)?§\s*(?:\*([^*]{3,}?)\*|_([^_]{3,}?)_)(?:\s+(?:in|of)\s+`([^`\s]+)`)?/g,
      )) {
        m[2] ??= m[3];
        m[3] = m[4];
        const named = m[1] ?? m[3];
        // A section of a test file or a script is not a document heading.
        if (named && !named.endsWith('.md')) continue;
        const want = norm(m[2]);
        let target = named ?? file;
        // Unnamed and absent here: the passage names the document once, a few
        // words before, as in "`TODO.md` … The live plan is § *What is next*".
        if (!named && match(ctx.files.get(file) ?? '', want).length === 0) {
          // The nearest document named before the reference in its passage.
          let s = i;
          while (s > 0 && lines[s - 1].trim() !== '') s--;
          const before = `${lines.slice(s, i).join(' ')} ${line.slice(0, m.index)}`;
          const docs = [...before.matchAll(/`([\w./~-]+\.md)`/g)]
            .map((x) => x[1])
            .filter((n) => n !== file && textOf(n) !== undefined);
          if (docs.length) target = docs[docs.length - 1];
        }
        const text = textOf(target);
        if (text === undefined) continue; // the repo's path check owns a missing file
        examined++;
        const hits = match(text, want);
        const where = `${file}:${i + 1}`;
        if (hits.length === 0) {
          findings.push(
            `${where} refers to § *${m[2]}* in ${target}, and no heading there starts with it`,
          );
        } else if (hits.length > 1) {
          findings.push(
            `${where} refers to § *${m[2]}* in ${target}, and ${hits.length} headings match ` +
              `(lines ${hits.map((h) => h.line).join(', ')}), so a reader cannot tell which`,
          );
        } else if (/superseded/i.test(hits[0].text)) {
          findings.push(
            `${where} refers to § *${m[2]}* in ${target}, and that heading ` +
              `(line ${hits[0].line}) is marked superseded`,
          );
        }
      }
    });
  }
  return { findings, examined };
}

/** Rule units: headings, and a bold sentence opening a line or a list item. */
export function ruleUnits(text) {
  const units = [];
  blankComments(text)
    .split('\n')
    .forEach((l, i) => {
      const h = l.match(/^#{1,6}\s+(.*)$/);
      const b = l.match(/^\s*(?:[-*]\s+|\d+\.\s+)?\*\*([^*]{12,}?)\*\*/);
      const s = h?.[1] ?? b?.[1];
      if (!s) return;
      const n = norm(s);
      if (n.split(' ').length >= 3) units.push({ line: i + 1, text: s, norm: n, raw: l });
    });
  return units;
}

/** D6: no heading or bold rule line restates a global one exactly; plain prose is not compared; near misses are advisory. */
function d6(ctx) {
  if (!ctx.globals)
    return { findings: ['~/.claude/ could not be read, so D6 is UNVERIFIED'], examined: 0 };
  const claude = ctx.files.get('CLAUDE.md') ?? '';
  const globalUnits = ctx.globals.flatMap(({ path, text }) =>
    ruleUnits(text).map((u) => ({ ...u, path })),
  );
  const byNorm = new Map(globalUnits.map((u) => [u.norm, u]));
  const findings = [];
  const advisory = [];
  const lines = claude.split('\n');
  const units = ruleUnits(claude);
  for (const u of units) {
    // A heading's marker may sit on the first non-blank line after it: the
    // template puts it directly below, and Prettier inserts a blank line.
    const after = /^#/.test(u.raw) ? (lines.slice(u.line).find((l) => l.trim()) ?? '') : '';
    const declared = /also-governs:/.test(`${lines[u.line - 2] ?? ''}${u.raw}${after}`);
    const exact = byNorm.get(u.norm);
    if (exact && !declared) {
      findings.push(
        `CLAUDE.md:${u.line} restates "${u.text}" from ${exact.path}:${exact.line} word for word. ` +
          'Point at the global statement, or mark the line <!-- also-governs: … --> if it is meant to live in both',
      );
      continue;
    }
    if (exact) continue;
    const a = new Set(u.norm.split(' '));
    for (const g of globalUnits) {
      const b = new Set(g.norm.split(' '));
      const inter = [...a].filter((w) => b.has(w)).length;
      if (inter / (a.size + b.size - inter) >= 0.6) {
        advisory.push(`CLAUDE.md:${u.line} "${u.text}" ~ ${g.path}:${g.line} "${g.text}"`);
        break;
      }
    }
  }
  return {
    findings,
    examined: units.length,
    report: advisory.length
      ? `${advisory.length} near miss(es), ADVISORY: a check that sees only identical text is not measuring ` +
        `duplication, so these are for a person to read:\n${advisory.map((a) => `      ${a}`).join('\n')}`
      : 'no near misses',
  };
}

/** The front matter of a rule file names `paths:` when the rule loads only for matching files. */
const pathScoped = (text) => {
  const m = text.match(/^---\n([\s\S]*?)\n---/);
  return m !== null && /^paths:/m.test(m[1]);
};

/**
 * D7: the text a session receives before its first prompt, against
 * `alwaysLoaded.maxKiB` (default 16). Counted: `CLAUDE.md` as injected, the global
 * and project rule files that carry no `paths:` key, `MEMORY.md`, and what the
 * SessionStart hooks print. A rule scoped by `paths:` loads only when a matching
 * file is read, so it is left out.
 */
const ALWAYS_LOADED_KIB = 16;
function d7(ctx) {
  const claude = strip(ctx.files.get('CLAUDE.md') ?? '');
  const parts = [['CLAUDE.md (injected)', Buffer.byteLength(claude)]];
  for (const g of ctx.globals ?? []) {
    if (g.path.includes('/rules/') && pathScoped(g.text)) continue;
    parts.push([g.path, Buffer.byteLength(g.text)]);
  }
  for (const [f, t] of ctx.files) {
    if (f.startsWith('.claude/rules/') && !pathScoped(t)) parts.push([f, Buffer.byteLength(t)]);
  }
  if (ctx.memory !== null && ctx.memory !== undefined)
    parts.push(['MEMORY.md', Buffer.byteLength(ctx.memory)]);
  if (ctx.sessionStart !== undefined)
    parts.push([
      `SessionStart output (${ctx.sessionStartHooks ?? 0} hook(s))`,
      Buffer.byteLength(ctx.sessionStart),
    ]);
  const total = parts.reduce((s, [, b]) => s + b, 0);
  const configured = ctx.config?.alwaysLoaded?.maxKiB;
  const max = typeof configured === 'number' && configured > 0 ? configured : ALWAYS_LOADED_KIB;
  const kib = (n) => (n / 1024).toFixed(1);
  const sum = parts.map(([p, b]) => `${p} ${kib(b)}`).join(', ');
  return {
    findings:
      total / 1024 > max
        ? [
            `always-loaded text is ${kib(total)} KiB, over alwaysLoaded.maxKiB ${max} (${sum}); every session pays it before the first prompt, so cut the largest part`,
          ]
        : [],
    examined: parts.length,
    value: total,
    report:
      `always-loaded ${kib(total)} KiB of ${max} — ${sum}` +
      (ctx.globals ? '' : '. ~/.claude/ unreadable, so the global files are missing from the sum'),
  };
}

/**
 * D8: `CLAUDE.md`'s injected non-blank lines, reported against the one target.
 * It reports and never fails: a repo over the target is told by how much, and
 * cutting it is a judgement about which rules apply every session.
 */
function d8(ctx) {
  const text = ctx.files.get('CLAUDE.md') ?? '';
  const injected = nonBlank(strip(text));
  const limit = ctx.config?.injected?.maxLines;
  const set = Number.isInteger(limit) && limit > 0;
  const target = set ? limit : CLAUDE_MD_TARGET;
  const source = set
    ? 'injected.maxLines in doctor.config.json, which check-injected enforces'
    : 'CLAUDE_MD_TARGET in doctor-profiles.mjs';
  const against = injected > target ? `${injected - target} over` : `${target - injected} under`;
  return {
    findings: [],
    examined: 1,
    value: injected,
    report:
      `CLAUDE.md ${injected} non-blank injected lines (${nonBlank(text)} on disk); ` +
      `target ${target} (${source}), ${against}`,
  };
}

const WORDS = Object.fromEntries(
  [
    'one',
    'two',
    'three',
    'four',
    'five',
    'six',
    'seven',
    'eight',
    'nine',
    'ten',
    'eleven',
    'twelve',
    'thirteen',
    'fourteen',
    'fifteen',
    'sixteen',
    'seventeen',
    'eighteen',
    'nineteen',
    'twenty',
  ]
    .map((w, i) => [w, i + 1])
    .concat(
      ['twenty', 'thirty'].flatMap((t, ti) =>
        ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'].map((u, ui) => [
          `${t}-${u}`,
          (ti + 2) * 10 + ui + 1,
        ]),
      ),
      [
        ['thirty', 30],
        ['forty', 40],
      ],
    ),
);
const toN = (s) => (/^\d+$/.test(s) ? Number(s) : WORDS[s.toLowerCase()]);

/** The gate script D9 reads: configured, else `check:fast` where it exists, else `check`. */
const gateScript = (ctx) =>
  ctx.config?.gateScript ??
  (ctx.pkg?.scripts?.['check:fast'] !== undefined ? 'check:fast' : 'check');

/** D9: a stated gate position and a stated not-in-the-gate command match `package.json`. */
function d9(ctx) {
  const gate = gateScript(ctx);
  const steps = (ctx.pkg?.scripts?.[gate] ?? '')
    .split('&&')
    .map((s) => s.trim())
    .filter(Boolean);
  const findings = [];
  let examined = 0;
  const esc = gate.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const stated = new RegExp(
    `\`([^\`]+)\`[^.\`]{0,60}?\\bis step ([a-z-]+|\\d+) of \`(${esc}|npm run ${esc}|npm run check)\``,
    'gi',
  );
  for (const [file, raw] of live(ctx)) {
    const text = blankComments(raw);
    const flat = text.replace(/\n/g, ' ');
    for (const m of flat.matchAll(stated)) {
      examined++;
      const n = toN(m[2]);
      const name = m[1].replace(/^node |^python3 |^\.\//, '');
      const at = steps.findIndex((s) => s.includes(name)) + 1;
      if (!n)
        findings.push(`${file}: "${m[1]} is step ${m[2]}" uses a number this check cannot read`);
      else if (at === 0)
        findings.push(`${file}: says \`${m[1]}\` is step ${m[2]} of ${m[3]}, and no step runs it`);
      else if (at !== n)
        findings.push(
          `${file}: says \`${m[1]}\` is step ${m[2]} (${n}) of ${m[3]}; package.json has it at ${at}`,
        );
    }
    const nig = text.match(/\*\*Not in the gate[\s\S]*?(?:\n\s*\n)/);
    if (nig) {
      for (const c of nig[0].matchAll(/`((?:npm run|node|python3|\.\/scripts\/)[^`]*)`/g)) {
        examined++;
        const cmd = c[1].trim();
        if (
          steps.includes(cmd) ||
          (steps.includes(`npm run ${cmd.replace(/^npm run /, '')}`) && cmd.startsWith('npm run'))
        ) {
          findings.push(`${file}: lists \`${cmd}\` as not in the gate, and ${gate} runs it`);
        }
      }
    }
  }
  return { findings, examined };
}

/**
 * D10: every tracked `*.md` is reachable from `CLAUDE.md`, by path or by its leaf
 * directory. An `archive/` beneath a directory leaves it a leaf: an archive is
 * the directory's own overflow, and its files are reached one by one from the
 * pointer lines the archiving leaves behind, never through the parent.
 *
 * A repo with no `CLAUDE.md` is walked from `README.md`, its ENTRY: a tooling
 * repo fills ENTRY alone, and walking from a file it does not have would call
 * every document it does have unreachable.
 */
function d10(ctx) {
  const files = [...ctx.files.keys()];
  const start =
    ctx.files.has('CLAUDE.md') || !ctx.files.has('README.md') ? 'CLAUDE.md' : 'README.md';
  const dirs = new Set(files.map((f) => dirname(f)).filter((d) => d !== '.'));
  const leaf = new Set(
    [...dirs].filter(
      (d) => ![...dirs].some((o) => o !== d && o !== `${d}/archive` && o.startsWith(`${d}/`)),
    ),
  );
  const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const pattern = (f) => {
    const p = [`${esc(f)}(?![\\w.-])`];
    if (leaf.has(dirname(f))) p.push(`${esc(`${dirname(f)}/`)}(?![\\w.-])`);
    return new RegExp(p.join('|'));
  };
  const re = new Map(files.map((f) => [f, pattern(f)]));
  const seen = new Set([start]);
  let frontier = [start];
  while (frontier.length) {
    const next = [];
    for (const src of frontier) {
      const text = ctx.files.get(src) ?? '';
      for (const f of files) {
        if (!seen.has(f) && re.get(f).test(text)) {
          seen.add(f);
          next.push(f);
        }
      }
    }
    frontier = next;
  }
  const lost = files.filter((f) => !seen.has(f)).sort();
  return {
    findings: lost.map(
      (f) =>
        `${f} is reachable from nothing: no document on a path from ${start} names it or its directory`,
    ),
    examined: files.length,
  };
}

/**
 * One repo's slot gaps, against its profile. `files` maps each tracked `*.md`
 * to its text, or to null where only the name is known.
 */
export function slotGaps(name, files, data = PROFILE_DATA) {
  const gaps = [];
  const profile = data.ESTATE[name];
  if (!profile) {
    return [`${name} has no profile: add it to ESTATE in scripts/doctor-profiles.mjs`];
  }
  const required = data.PROFILES[profile];
  if (!required)
    return [
      `${name}: profile \`${profile}\` is not one of ${Object.keys(data.PROFILES).join(', ')}`,
    ];
  const filled = new Set();
  for (const [f, text] of files) {
    const slot = slotOf(f, text, data);
    if (slot && !(slot in data.SLOTS)) {
      gaps.push(
        `${name}: ${f} declares slot \`${slot}\`, which is not one of ${Object.keys(data.SLOTS).join(', ')}`,
      );
      continue;
    }
    if (slot) filled.add(slot);
    else if (!f.includes('/') && !isGenerated(text ?? '')) {
      gaps.push(
        `${name}: ${f} fills no slot: give it front matter naming one, or fold it into a document that has one`,
      );
    }
  }
  for (const s of required) {
    if (!filled.has(s))
      gaps.push(
        `${name}: profile \`${profile}\` requires ${s} (${data.SLOTS[s].holds}), and no tracked *.md fills it`,
      );
  }
  return gaps;
}

/** D11: this repo fills its profile's slots and every root `*.md` has one; siblings are reported. */
function d11(ctx) {
  const data = ctx.profiles ?? PROFILE_DATA;
  const findings = slotGaps(ctx.name, ctx.files, data);
  const lines = [
    `${ctx.name} is \`${data.ESTATE[ctx.name] ?? 'no profile'}\`: ${findings.length ? `${findings.length} gap(s), above` : 'every required slot filled'}`,
  ];
  if (ctx.repos === null) {
    lines.push(
      `the sibling repos could not be listed under ${ctx.reposRoot ?? 'the repos root'}, so only this one was examined`,
    );
  } else {
    for (const r of ctx.repos.filter((x) => x.name !== ctx.name)) {
      const gaps = slotGaps(r.name, r.files, data);
      lines.push(
        `${r.name} is \`${data.ESTATE[r.name] ?? 'no profile'}\`: ${gaps.length ? `${gaps.length} gap(s), NOT GATED here` : 'every required slot filled'}`,
      );
      for (const g of gaps) lines.push(`  ${g}`);
    }
  }
  return {
    findings,
    examined: 1 + (ctx.repos?.filter((x) => x.name !== ctx.name).length ?? 0),
    report: lines.join('\n         '),
  };
}

/** D12: front matter present, within its slot's age, not newer than the file's last commit. */
function d12(ctx) {
  const findings = [];
  let examined = 0;
  const slots = (ctx.profiles ?? PROFILE_DATA).SLOTS;
  const { audits, archive } = auditDirs(ctx);
  const exempt = [
    [
      (f) => (dirname(f) === audits || dirname(f) === archive) && DATED.test(basename(f)),
      'a dated audit report',
    ],
    ...(ctx.config?.noFrontMatter ?? []).map(([p, why]) => [(f) => new RegExp(p).test(f), why]),
  ];
  for (const [f, t] of ctx.files) {
    if (isGenerated(t) || exempt.some(([test]) => test(f))) continue;
    examined++;
    const fm = frontMatter(t);
    if (!fm) {
      findings.push(`${f} has no front matter, so it declares no slot, reader or cadence`);
      continue;
    }
    for (const k of FRONT_MATTER_KEYS) {
      if (!fm[k]) findings.push(`${f}: front matter has no \`${k}\``);
    }
    if (!(fm.slot in slots)) {
      findings.push(`${f}: slot \`${fm.slot}\` is not one of ${Object.keys(slots).join(', ')}`);
      continue;
    }
    const reviewed = fm['last-reviewed'];
    if (!/^\d{4}-\d{2}-\d{2}$/.test(reviewed ?? '')) continue;
    const max = slots[fm.slot].maxAge;
    const age = daysBetween(reviewed, ctx.today);
    if (max !== null && age > max)
      findings.push(`${f}: last reviewed ${reviewed}, ${age} days ago, past ${fm.slot}'s ${max}`);
    const committed = ctx.gitDate(f);
    if (committed && reviewed > committed) {
      findings.push(
        `${f}: last-reviewed ${reviewed} is newer than its last commit ${committed}, so the date was ` +
          'typed without the file changing: a review asserted and not performed',
      );
    }
  }
  return { findings, examined };
}

/**
 * An audit report's confirmed findings, each with whether it carries an
 * Outcome line.
 *
 * A confirmed section is a `## ` heading opening with *Confirmed* or
 * *Findings*; each `### ` under it is one finding, running to the next heading
 * of either level. An Outcome line is a bold `Outcome` anywhere in that body,
 * which covers both shapes in the field: `- **Outcome:** fixed` and
 * `**Outcome (appended 2026-09-09):**`. A report whose findings sit in another
 * shape parses to none, and a report with none is never eligible to move: an
 * unread closure is an unverified one.
 */
export function confirmedFindings(text) {
  const out = [];
  let inConfirmed = false;
  let current = null;
  let fence = false;
  text.split('\n').forEach((l, i) => {
    if (/^\s{0,3}(```|~~~)/.test(l)) fence = !fence;
    if (fence) return;
    const h = l.match(/^(#{2,3})\s+(.*)$/);
    if (h && h[1] === '##') {
      inConfirmed = /^(confirmed|findings)\b/i.test(h[2]);
      current = null;
      return;
    }
    if (h && inConfirmed) {
      current = { line: i + 1, title: h[2], outcome: false };
      out.push(current);
      return;
    }
    if (current && /\*\*Outcome\b/.test(l)) current.outcome = true;
  });
  return out;
}

/** D13: retention, per report. Eligible and unmoved fails; archived and open fails. */
function d13(ctx) {
  const { audits, archive } = auditDirs(ctx);
  const reports = [...ctx.files.keys()]
    .filter((f) => (dirname(f) === audits || dirname(f) === archive) && DATED.test(basename(f)))
    .map((f) => ({ file: f, date: basename(f).match(DATED)[1], archived: dirname(f) === archive }))
    .sort((a, b) => b.date.localeCompare(a.date, 'en') || a.file.localeCompare(b.file, 'en'));
  if (reports.length === 0) {
    return {
      findings: [],
      examined: 0,
      report: `no dated reports under ${audits}/, so there is nothing to retain`,
    };
  }
  // The newest three, and every report sharing the third one's date.
  const cutoff = reports[Math.min(2, reports.length - 1)].date;
  const findings = [];
  const lines = [];
  let parsed = 0;
  for (const r of reports) {
    const found = confirmedFindings(ctx.files.get(r.file) ?? '');
    parsed += found.length;
    const open = found.filter((x) => !x.outcome);
    const newest = r.date >= cutoff;
    const closed = found.length > 0 && open.length === 0;
    let verdict;
    // The verdict says what to do with the file, by its state:
    // "eligible to move" on an archived file, and "kept" on
    // a draft, were each read as an order to move it.
    if (newest) verdict = 'among the newest three, kept';
    else if (found.length === 0) verdict = 'kept: no readable finding, do not archive';
    else if (open.length)
      verdict = `${open.length} of ${found.length} confirmed finding(s) carry no Outcome line; kept`;
    else if (r.archived) verdict = 'archived, closed';
    else
      verdict = `all ${found.length} confirmed finding(s) carry an Outcome line; eligible to move`;
    lines.push(`${r.file}: ${verdict}`);
    if (!r.archived && !newest && closed) {
      findings.push(
        `${r.file}: every one of its ${found.length} confirmed findings carries an Outcome line and it is not among ` +
          `the newest three, so it should have moved to ${archive}/ with a one-line pointer in ${audits}/README.md`,
      );
    }
    if (r.archived && newest) {
      findings.push(
        `${r.file}: archived, and it is among the newest three, which the retention rule keeps in place`,
      );
    } else if (r.archived && !closed) {
      findings.push(
        `${r.file}: archived with ${found.length === 0 ? 'no readable confirmed finding' : `${open.length} confirmed finding(s) and no Outcome line`}, ` +
          (found.length === 0
            ? 'so nothing shows it closed'
            : `first at line ${open[0].line}: "${open[0].title}"`),
      );
    }
  }
  // The positive control: a pattern that reads nothing passes every report as unreadable.
  if (parsed === 0) {
    findings.push(
      `no confirmed finding was read in any of ${reports.length} report(s), so the pattern matched nothing and D13 proves nothing`,
    );
  }
  return { findings, examined: reports.length, report: lines.join('\n         ') };
}

const CITE =
  /(?:~\/)?[\w.-]+(?:\/[\w.-]+)*\.(?:md|mjs|cjs|js|ts|tsx|py|sh|json|ya?ml|toml)(?::\d+)?(?![\w/])/g;

/** The paths a global rule file names, each with its line. URLs are not paths. */
export function citations(text) {
  const out = [];
  text.split('\n').forEach((raw, i) => {
    const l = raw.replace(/https?:\/\/\S+/g, ' ');
    for (const m of l.matchAll(CITE)) {
      const before = l[m.index - 1] ?? '';
      if (/[\w/.@-]/.test(before)) continue; // the tail of a longer token
      out.push({ line: i + 1, token: m[0] });
    }
  });
  return out;
}

/** D14: every path a global rule file cites resolves, and a cited line exists. */
function d14(ctx) {
  if (!ctx.globals) {
    return {
      findings: [
        '~/.claude/ could not be read, so D14 is UNVERIFIED: no global rule file was examined',
      ],
      examined: 0,
    };
  }
  const findings = [];
  const advisory = [];
  let examined = 0;
  const repos = ctx.repos ?? [];
  for (const g of ctx.globals) {
    for (const c of citations(g.text)) {
      examined++;
      const [, path, lineNo] = c.token.match(/^(.*?)(?::(\d+))?$/);
      const candidates = path.startsWith('~/')
        ? [join(ctx.home, path.slice(2))]
        : [
            join(g.dir, path),
            join(ctx.home, '.claude', path),
            ...(ctx.reposRoot ? [join(ctx.reposRoot, path)] : []),
            ...repos.map((r) => join(r.root, path)),
          ];
      const hit = candidates.map((p) => [p, ctx.readAbs(p)]).find(([, t]) => t !== null);
      if (!hit) {
        findings.push(`${g.path}:${c.line} cites ${c.token}, which resolves nowhere`);
        continue;
      }
      if (lineNo) {
        const lines = hit[1].split('\n');
        const n = Number(lineNo);
        if (n > lines.length) {
          findings.push(
            `${g.path}:${c.line} cites ${c.token}, and that file has ${lines.length} lines`,
          );
          continue;
        }
        const under = headings(lines.slice(0, n).join('\n'))
          .filter((h) => h.level <= 2)
          .pop();
        advisory.push(
          `${g.path}:${c.line} cites ${c.token}, which lands under "${under?.text ?? 'no heading'}"`,
        );
      }
    }
  }
  // The positive control: global files that exist and name no path are a pattern that cannot match.
  if (examined === 0)
    findings.push(
      `${ctx.globals.length} global file(s) read and no path found in any, so the pattern matched nothing and D14 proves nothing`,
    );
  return {
    findings,
    examined,
    report: advisory.length
      ? `${advisory.length} line citation(s), ADVISORY: a line number survives an edit above it only by luck, so read where each lands:\n` +
        advisory.map((a) => `           ${a}`).join('\n')
      : undefined,
  };
}

/** D16: a claim one passage retracted, still asserted elsewhere in the same document. */
function d16(ctx) {
  const findings = [];
  let examined = 0;
  const marker = /\b(?:this|it|that)\s+(?:said|read)\s+\*"?([^*"\n]{14,}?)"?\*/gi;
  for (const [file, raw] of live(ctx)) {
    const lines = blankComments(raw).split('\n');
    lines.forEach((line, i) => {
      for (const m of line.matchAll(marker)) {
        examined++;
        const claim = m[1].trim();
        lines.forEach((other, j) => {
          if (j === i || !other.toLowerCase().includes(claim.toLowerCase())) return;
          if (/\b(said|read|until|was|corrected|retracted)\b/i.test(other)) return;
          findings.push(
            `${file}:${j + 1} still asserts "${claim}", which ${file}:${i + 1} retracted`,
          );
        });
      }
    });
  }
  return { findings, examined };
}

// ─────────────────────────────────────────────────────────────── the table

const FM = (slot) => `<!--\nfront-matter\nslot: ${slot}\n-->\n`;
const REPORT = (outcome) =>
  `# R\n## Confirmed\n### C1. a thing was wrong\nproof\n${outcome ? '- **Outcome:** fixed\n' : ''}## Clean\n`;

/** Each check with a planted defect it must detect: D17 runs these. */
export const CHECKS = [
  {
    id: 'D2',
    what: 'section references resolve to one live heading',
    run: d2,
    gates: true,
    control: {
      files: new Map([
        ['A.md', `# A\n${FM('CONTEXT')}See \`B.md\` § *Nowhere*.\n`],
        ['B.md', '# B\n## Somewhere\n'],
      ]),
    },
  },
  {
    id: 'D6',
    what: 'no CLAUDE.md heading or bold rule line restates a global one',
    run: d6,
    gates: true,
    control: {
      files: new Map([['CLAUDE.md', '# C\n**Never assume. Run the command.** here too\n']]),
      globals: [{ path: 'rules/x.md', dir: '/g', text: '## Never assume. Run the command.\n' }],
    },
  },
  {
    id: 'D7',
    what: 'always-loaded size stays under alwaysLoaded.maxKiB',
    run: d7,
    gates: true,
    control: {
      files: new Map([['CLAUDE.md', '# C\nrule\n']]),
      globals: [],
      memory: '',
      config: { alwaysLoaded: { maxKiB: 0.001 } },
    },
  },
  {
    id: 'D8',
    what: 'CLAUDE.md injected lines (report)',
    run: d8,
    gates: false,
    control: { files: new Map([['CLAUDE.md', '# C\nrule\n']]) },
  },
  {
    id: 'D9',
    what: 'stated gate positions match package.json',
    run: d9,
    gates: true,
    control: {
      files: new Map([
        ['A.md', `# A\n${FM('CONTEXT')}\`scripts/b.mjs\` is step one of \`check:fast\`.\n`],
      ]),
      pkg: { scripts: { 'check:fast': 'node scripts/a.mjs && node scripts/b.mjs' } },
    },
  },
  {
    id: 'D10',
    what: 'every tracked *.md reachable from CLAUDE.md (README.md where there is none)',
    run: d10,
    gates: true,
    control: {
      files: new Map([
        ['CLAUDE.md', '# C\n'],
        ['docs/orphan.md', '# O\n'],
      ]),
    },
  },
  {
    id: 'D11',
    what: "this repo fills its profile's slots",
    run: d11,
    gates: true,
    control: {
      name: 'r',
      profiles: { ...PROFILE_DATA, ESTATE: { r: 'app' } },
      files: new Map([
        ['README.md', '# R\n'],
        ['CLAUDE.md', '# C\n'],
        ['TODO.md', '# T\n'],
        ['DECISIONS.md', '# D\n'],
        ['RULINGS.md', '# R\n'],
      ]),
    },
  },
  {
    id: 'D12',
    what: 'front matter present, in date, and honest',
    run: d12,
    gates: true,
    control: {
      files: new Map([['A.md', '# A\n']]),
      today: '2026-09-22',
      gitDate: () => '2026-09-22',
    },
  },
  {
    id: 'D13',
    what: 'audit retention: closed reports moved, archived reports closed',
    run: d13,
    gates: true,
    control: {
      files: new Map(
        ['2026-09-01-a', '2026-09-02-b', '2026-09-03-c', '2026-09-04-d'].map((n, i) => [
          `docs/audits/${n}.md`,
          REPORT(i === 0),
        ]),
      ),
    },
  },
  {
    id: 'D14',
    what: 'every path a global rule file cites resolves',
    run: d14,
    gates: true,
    control: {
      globals: [
        { path: '~/.claude/rules/x.md', dir: '/h/.claude/rules', text: 'see `gone/LEDGER.md`\n' },
      ],
      home: '/h',
      readAbs: () => null,
    },
  },
  {
    id: 'D16',
    what: 'no retracted claim still asserted',
    run: d16,
    gates: true,
    control: {
      files: new Map([
        [
          'A.md',
          `# A\n${FM('CONTEXT')}This read *the gate has nine steps* until today.\nThe gate has nine steps, as everyone knows.\n`,
        ],
      ]),
    },
  },
];

/** A context with nothing in it, which each control and each selftest case fills in. */
export const EMPTY = {
  name: 'r',
  files: new Map(),
  pkg: {},
  config: {},
  globals: null,
  memory: null,
  repos: null,
  reposRoot: null,
  home: '/h',
  readAbs: () => null,
  profiles: PROFILE_DATA,
  today: '2026-09-22',
  gitDate: () => null,
};

/** D17: every check detects its own planted defect, so its zero on the real tree means something. */
export function d17(checks = CHECKS) {
  const findings = [];
  for (const c of checks) {
    const r = c.run({ ...EMPTY, ...c.control });
    const caught = c.gates ? r.findings.length > 0 : (r.value ?? 0) > 0;
    if (!caught)
      findings.push(
        `${c.id} (${c.what}) found nothing in its planted defect, so its zero on the tree proves nothing`,
      );
  }
  return { findings, examined: checks.length };
}

// ─────────────────────────────────────────────────────────────── the real tree

const readOr = (p) => {
  try {
    return statSync(p).isFile() ? readFileSync(p, 'utf8') : null;
  } catch {
    return null;
  }
};

/**
 * The main checkout a working tree belongs to. A linked worktree such as
 * `<repo>/.claude/worktrees/<name>` has its own folder name and parent, so a
 * name or sibling folder taken from it named the worktree and gave two false
 * failures. Git's common directory is the main checkout's
 * `.git` from either place. A bare repository, or no git, keeps `root`.
 */
export function mainCheckout(root) {
  try {
    const common = execFileSync(
      'git',
      ['rev-parse', '--path-format=absolute', '--git-common-dir'],
      { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] },
    )
      .trim()
      .split('\n')
      .pop();
    // Git before 2.31 echoes the unknown flag on a line of its own.
    return isAbsolute(common) && basename(common) === '.git' ? dirname(common) : root;
  } catch {
    return root;
  }
}

/**
 * What the SessionStart hooks print, and how many ran: the commands in the repo's
 * `.claude/settings.json`. Each
 * runs in `root` with a SessionStart payload on stdin and a ten-second limit; a hook
 * that fails still counts for what it printed. NOT read: user-level settings and
 * every plugin's hooks, so the figure is a floor.
 */
export function sessionStartOutput(root) {
  const sources = [[join(root, '.claude', 'settings.json'), root]];
  let text = '';
  let hooks = 0;
  for (const [file] of sources) {
    let entries;
    try {
      entries = JSON.parse(readOr(file) ?? '{}').hooks?.SessionStart ?? [];
    } catch {
      entries = [];
    }
    for (const h of entries
      .flatMap((e) => e.hooks ?? [])
      .filter((x) => x.type === 'command' && typeof x.command === 'string')) {
      hooks++;
      const input = JSON.stringify({
        hook_event_name: 'SessionStart',
        source: 'startup',
        cwd: root,
      });
      try {
        text += execFileSync('sh', ['-c', h.command], {
          cwd: root,
          encoding: 'utf8',
          timeout: 10000,
          input,
          stdio: ['pipe', 'pipe', 'ignore'],
          env: { ...process.env, CLAUDE_PROJECT_DIR: root },
        });
      } catch (e) {
        text += e.stdout ?? '';
      }
    }
  }
  return { text, hooks };
}

export function context(root, { repos: reposFlag } = {}) {
  const git = (cwd, ...a) => execFileSync('git', a, { cwd, encoding: 'utf8' });
  const checkout = mainCheckout(root);
  const listMd = (cwd) =>
    [
      ...new Set(
        git(cwd, 'ls-files', '--cached', '--others', '--exclude-standard', '*.md')
          .split('\n')
          .filter(Boolean),
      ),
    ].filter((f) => existsSync(join(cwd, f)));
  // Untracked but not ignored too: a new document is
  // exactly the one a check should see before it is committed.
  const files = new Map(listMd(root).map((f) => [f, readFileSync(join(root, f), 'utf8')]));
  const config = JSON.parse(readOr(join(root, 'doctor.config.json')) ?? '{}');
  const home = homedir();
  let globals;
  try {
    const rulesDir = join(home, '.claude', 'rules');
    // Since 2026-10-29 the global rules are one file in rules/, and
    // ~/.claude/CLAUDE.md is optional.
    const top = readOr(join(home, '.claude', 'CLAUDE.md'));
    globals = (
      top === null ? [] : [{ path: '~/.claude/CLAUDE.md', dir: join(home, '.claude'), text: top }]
    ).concat(
      readdirSync(rulesDir)
        .filter((f) => f.endsWith('.md'))
        .sort()
        .map((f) => ({
          path: `~/.claude/rules/${f}`,
          dir: rulesDir,
          text: readFileSync(join(rulesDir, f), 'utf8'),
        })),
    );
  } catch {
    globals = null;
  }
  const { text: sessionStart, hooks: sessionStartHooks } = sessionStartOutput(root);
  let memory = null;
  try {
    const projects = join(home, '.claude', 'projects');
    const slug = readdirSync(projects).find((d) => d.endsWith(basename(checkout)));
    if (slug) memory = readFileSync(join(projects, slug, 'memory', 'MEMORY.md'), 'utf8');
  } catch {
    memory = null;
  }
  const reposRoot = resolve(
    reposFlag ??
      process.env.DOCTOR_REPOS ??
      (config.reposRoot ? join(root, config.reposRoot) : dirname(checkout)),
  );
  let repos;
  try {
    repos = readdirSync(reposRoot)
      .sort()
      .filter(
        (d) => statSync(join(reposRoot, d)).isDirectory() && existsSync(join(reposRoot, d, '.git')),
      )
      .map((d) => {
        const r = join(reposRoot, d);
        return { name: d, root: r, files: new Map(listMd(r).map((f) => [f, readOr(join(r, f))])) };
      });
  } catch {
    repos = null;
  }
  return {
    root,
    name: basename(checkout),
    files,
    pkg: JSON.parse(readOr(join(root, 'package.json')) ?? '{}'),
    config,
    globals,
    memory,
    sessionStart,
    sessionStartHooks,
    repos,
    reposRoot,
    home,
    readAbs: readOr,
    profiles: PROFILE_DATA,
    today: new Date().toISOString().slice(0, 10),
    gitDate: (f) => {
      try {
        return git(root, 'log', '-1', '--format=%cs', '--', f).trim() || null;
      } catch {
        return null;
      }
    },
  };
}

export function main(root, { only = null, repos = undefined } = {}) {
  const ctx = context(root, { repos });
  const chosen = only ? CHECKS.filter((c) => only.includes(c.id)) : CHECKS;
  if (only && chosen.length !== only.length) {
    const unknown = only.filter((id) => !CHECKS.some((c) => c.id === id));
    console.log(
      `${RED}DOCTOR: no such check ${unknown.join(', ')}; the checks are ${CHECKS.map((c) => c.id).join(', ')}${OFF}`,
    );
    return 2;
  }
  let failed = 0;
  const results = [
    ...chosen.map((c) => [c, c.run(ctx)]),
    [{ id: 'D17', what: 'every check detects its planted defect', gates: true }, d17()],
  ];
  for (const [c, r] of results) {
    const bad = c.gates && r.findings.length > 0;
    if (bad) failed++;
    const tag = !c.gates
      ? `${YELLOW}REPORT${OFF}`
      : bad
        ? `${RED}FAIL  ${OFF}`
        : `${GREEN}ok    ${OFF}`;
    console.log(`${tag} ${c.id.padEnd(4)} ${c.what} — ${r.examined} examined`);
    for (const f of c.gates ? r.findings : []) console.log(`         ${f}`);
    if (r.report) console.log(`         ${r.report}`);
  }
  const scope = only ? ` (only ${only.join(', ')}, plus D17)` : '';
  console.log(
    failed
      ? `${RED}DOCTOR: ${failed} check(s) failed in ${ctx.name}${scope}${OFF}`
      : `${GREEN}DOCTOR: every gating check passed in ${ctx.name}${scope}${OFF}`,
  );
  return failed ? 1 : 0;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const arg = (flag) => {
    const i = process.argv.indexOf(flag);
    return i === -1 ? undefined : process.argv[i + 1];
  };
  process.exitCode = main(resolve(arg('--root') ?? process.cwd()), {
    only:
      arg('--only')
        ?.split(',')
        .map((s) => s.trim().toUpperCase()) ?? null,
    repos: arg('--repos'),
  });
}
