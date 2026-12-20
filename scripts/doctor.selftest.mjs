#!/usr/bin/env node
// check-private:allow-file (this script reads the owner's optional global rules folder)
/**
 * Does each of the doctor's gating checks fail on its own defect, name it, and
 * pass on the clean version of the same input?
 *
 * One deliberate break per check, asserting what the failure was and never
 * only that there was one. Each case returns `true`, or a sentence saying what
 * came back instead. Declared as one `const cases = [ … ];` with a two-space
 * `[` per case, so the number
 * this prints can be gated.
 */

import { mkdtempSync, mkdirSync, writeFileSync, rmSync, realpathSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  CHECKS,
  EMPTY,
  d17,
  blankComments,
  confirmedFindings,
  citations,
  context,
  sessionStartOutput,
} from './doctor.mjs';
import { SLOTS, PROFILES, SLOT_BY_NAME, CLAUDE_MD_TARGET } from './doctor-profiles.mjs';

const run = (id, ctx) => CHECKS.find((c) => c.id === id).run({ ...EMPTY, ...ctx });
const FM = (slot, reviewed = '2026-09-20') =>
  `<!--\nfront-matter\nslot: ${slot}\nreader: r\ncadence: c\nlast-reviewed: ${reviewed}\n-->\n`;

/** `true` when the findings match `want` (null: none at all), else what came back. */
const finds = (result, want) => {
  const text = result.findings.join('\n');
  const ok = want === null ? result.findings.length === 0 : want.test(text);
  return ok || `wanted ${want === null ? 'no findings' : want}, got: ${text || '(none)'}`;
};
const says = (text, want) => want.test(text ?? '') || `wanted ${want}, got: ${text ?? '(nothing)'}`;

// Fixtures shared by several cases.
const b = '# B\n## Somewhere good\n## Twice\n## Twice\n## Old — SUPERSEDED\n';
const A = (body, slot = 'CONTEXT') =>
  new Map([
    ['A.md', `# A\n${FM(slot)}${body}`],
    ['B.md', b],
  ]);
const globals = [
  { path: '~/.claude/rules/x.md', dir: '/g', text: '## Never assume. Run the command.\n' },
];
const pkg = { scripts: { 'check:fast': 'node scripts/a.mjs && node scripts/b.mjs' } };
const profiles = (estate) => ({ SLOTS, PROFILES, SLOT_BY_NAME, ESTATE: estate });
const app = new Map([
  ['README.md', '# R\n'],
  ['CLAUDE.md', '# C\n'],
  ['RULINGS.md', '# R\n'],
  ['DESIGN.md', '# D\n'],
  ['TODO.md', '# T\n'],
  ['DECISIONS.md', '# D\n'],
]);
const noDesign = new Map([...app].filter(([f]) => f !== 'DESIGN.md'));
const R = (closed, n = 2) =>
  `# R\n## Confirmed\n${Array.from({ length: n }, (_, i) => `### C${i + 1}. wrong\nproof\n${closed ? '- **Outcome:** fixed\n' : ''}`).join('')}## Suspicions\n### S1. maybe\n`;
const reports = (entries) => ({ files: new Map(entries.map(([f, t]) => [`docs/audits/${f}`, t])) });
const newest = [
  ['2026-09-20-a.md', R(false)],
  ['2026-09-21-b.md', R(false)],
  ['2026-09-22-c.md', R(false)],
];
const disk = new Map([
  ['/h/.claude/rules/b.md', '# b\n'],
  ['/dev/example-app/DECISIONS.md', '# D\n## one\nx\n## two\ny\n'],
  ['/h/.claude/hooks/x.py', 'x'],
]);
const g14 = (text) => ({
  globals: [{ path: '~/.claude/rules/a.md', dir: '/h/.claude/rules', text }],
  home: '/h',
  reposRoot: '/dev',
  repos: [{ name: 'example-app', root: '/dev/example-app', files: new Map() }],
  readAbs: (p) => disk.get(p) ?? null,
});
const blind = (id) =>
  CHECKS.map((c) => (c.id === id ? { ...c, run: () => ({ findings: [], examined: 0 }) } : c));

const cases = [
  // D2 ─ a reference to a heading that is missing, doubled, or superseded
  [
    'D2 clean: resolves to one heading',
    () => finds(run('D2', { files: A('See `B.md` § *Somewhere good*.\n') }), null),
  ],
  [
    'D2 missing heading, naming both files',
    () =>
      finds(
        run('D2', { files: A('See `B.md` § *Nowhere*.\n') }),
        /A\.md:\d+ refers to § \*Nowhere\* in B\.md, and no heading/,
      ),
  ],
  [
    'D2 ambiguous heading',
    () => finds(run('D2', { files: A('See `B.md` § *Twice*.\n') }), /2 headings match/),
  ],
  [
    'D2 reads the underscore form Prettier writes',
    () =>
      finds(
        run('D2', { files: A('See `B.md` § _Nowhere_.\n') }),
        /refers to § \*Nowhere\* in B\.md, and no heading/,
      ),
  ],
  [
    'D2 resolves a global rule file named on the line before',
    () =>
      finds(
        run('D2', { globals, files: A('Point at `~/.claude/rules/x.md`\n§ _Never assume_.\n') }),
        null,
      ),
  ],
  [
    'D2 a missing heading in a global rule file, naming it',
    () =>
      finds(
        run('D2', { globals, files: A('Point at `~/.claude/rules/x.md`\n§ _Always guess_.\n') }),
        /refers to § \*Always guess\* in ~\/\.claude\/rules\/x\.md, and no heading/,
      ),
  ],
  [
    'D2 superseded heading',
    () => finds(run('D2', { files: A('See § *Old* in `B.md`.\n') }), /marked superseded/),
  ],
  [
    'D2 a section of a test file is not a heading',
    () => finds(run('D2', { files: A('`x.test.ts` § *a case name*.\n') }), null),
  ],
  [
    'D2 a HISTORY file is not scanned',
    () => finds(run('D2', { files: A('See `B.md` § *Nowhere*.\n', 'HISTORY') }), null),
  ],

  // D6 ─ a global rule restated word for word
  [
    'D6 exact restatement, naming the global file',
    () =>
      finds(
        run('D6', {
          files: new Map([['CLAUDE.md', '**Never assume. Run the command.** here\n']]),
          globals,
        }),
        /restates "Never assume\. Run the command\." from ~\/\.claude\/rules\/x\.md:1/,
      ),
  ],
  [
    'D6 declared with also-governs',
    () =>
      finds(
        run('D6', {
          files: new Map([
            ['CLAUDE.md', '<!-- also-governs: here -->\n**Never assume. Run the command.**\n'],
          ]),
          globals,
        }),
        null,
      ),
  ],
  [
    'D6 a restatement inside a comment does not count',
    () =>
      finds(
        run('D6', {
          files: new Map([['CLAUDE.md', '<!--\n**Never assume. Run the command.**\n-->\n']]),
          globals,
        }),
        null,
      ),
  ],
  [
    'D6 a heading declared on the line after it',
    () =>
      finds(
        run('D6', {
          files: new Map([
            ['CLAUDE.md', '### Never assume. Run the command.\n<!-- also-governs: here -->\n'],
          ]),
          globals,
        }),
        null,
      ),
  ],
  [
    'D6 a heading declared after the blank line Prettier inserts',
    () =>
      finds(
        run('D6', {
          files: new Map([
            ['CLAUDE.md', '### Never assume. Run the command.\n\n<!-- also-governs: here -->\n'],
          ]),
          globals,
        }),
        null,
      ),
  ],
  [
    'D6 a bold line is not declared by the line after it',
    () =>
      finds(
        run('D6', {
          files: new Map([
            ['CLAUDE.md', '**Never assume. Run the command.**\n<!-- also-governs: here -->\n'],
          ]),
          globals,
        }),
        /CLAUDE\.md:1 restates "Never assume\. Run the command\."/,
      ),
  ],
  [
    'D6 no ~/.claude says UNVERIFIED',
    () => finds(run('D6', { files: new Map([['CLAUDE.md', '# C\n']]) }), /UNVERIFIED/),
  ],

  // D8 ─ reports against the one target, in both directions, and never fails
  [
    'D8 under the target, naming the constant and the margin',
    () =>
      says(
        run('D8', { files: new Map([['CLAUDE.md', '# C\nrule\n']]) }).report,
        new RegExp(
          `2 non-blank injected lines .*target ${CLAUDE_MD_TARGET} \\(CLAUDE_MD_TARGET in doctor-profiles\\.mjs\\), ${CLAUDE_MD_TARGET - 2} under`,
        ),
      ),
  ],
  [
    'D8 over the target counts injected lines only, and still finds nothing',
    () => {
      const text = `<!--\n${'hidden\n'.repeat(50)}-->\n${'rule\n'.repeat(CLAUDE_MD_TARGET + 3)}`;
      const r = run('D8', { files: new Map([['CLAUDE.md', text]]) });
      return finds(r, null) === true ? says(r.report, /, 3 over$/) : finds(r, null);
    },
  ],
  [
    'D8 reports against injected.maxLines when a repo configures it, the figure check-injected enforces',
    () =>
      says(
        run('D8', {
          files: new Map([['CLAUDE.md', '# C\nrule\n']]),
          config: { injected: { maxLines: 200 } },
        }).report,
        /target 200 \(injected\.maxLines in doctor\.config\.json, which check-injected enforces\), 198 under$/,
      ),
  ],
  // D9 ─ a stated position or a not-in-the-gate command against package.json
  [
    'D9 clean position',
    () =>
      finds(run('D9', { files: A('`scripts/b.mjs` is step two of `check:fast`.\n'), pkg }), null),
  ],
  [
    'D9 wrong position, naming the real one',
    () =>
      finds(
        run('D9', { files: A('`scripts/b.mjs` is step one of `check:fast`.\n'), pkg }),
        /is step one \(1\) of check:fast; package\.json has it at 2/,
      ),
  ],
  [
    'D9 not-in-the-gate command that is in it',
    () =>
      finds(
        run('D9', { files: A('**Not in the gate** — `node scripts/a.mjs`.\n\n'), pkg }),
        /lists `node scripts\/a\.mjs` as not in the gate, and check:fast runs it/,
      ),
  ],
  [
    'D9 reads `check` where there is no `check:fast`',
    () =>
      finds(
        run('D9', {
          files: A('`scripts/b.mjs` is step one of `npm run check`.\n'),
          pkg: { scripts: { check: 'node scripts/a.mjs && node scripts/b.mjs' } },
        }),
        /of npm run check; package\.json has it at 2/,
      ),
  ],

  // D10 ─ a document nothing reaches
  [
    'D10 clean',
    () =>
      finds(
        run('D10', {
          files: new Map([
            ['CLAUDE.md', 'see `docs/x.md`\n'],
            ['docs/x.md', '# x\n'],
          ]),
        }),
        null,
      ),
  ],
  [
    'D10 an archive beneath a directory keeps it a leaf',
    () =>
      finds(
        run('D10', {
          files: new Map([
            ['CLAUDE.md', 'see `docs/a/`\n'],
            ['docs/a/r.md', '# r\n'],
            ['docs/a/archive/o.md', '# o\n'],
            ['docs/a/README.md', '`docs/a/archive/o.md`\n'],
          ]),
        }),
        null,
      ),
  ],
  [
    'D10 an archived file nothing names is lost',
    () =>
      finds(
        run('D10', {
          files: new Map([
            ['CLAUDE.md', 'see `docs/a/`\n'],
            ['docs/a/r.md', '# r\n'],
            ['docs/a/archive/o.md', '# o\n'],
          ]),
        }),
        /docs\/a\/archive\/o\.md is reachable from nothing/,
      ),
  ],
  [
    'D10 walks from README.md where there is no CLAUDE.md',
    () =>
      finds(
        run('D10', {
          files: new Map([
            ['README.md', 'see `docs/x.md`\n'],
            ['docs/x.md', '# x\n'],
            ['docs/y.md', '# y\n'],
          ]),
        }),
        /^docs\/y\.md is reachable from nothing: no document on a path from README\.md/,
      ),
  ],
  [
    'D10 orphan, naming it',
    () =>
      finds(
        run('D10', {
          files: new Map([
            ['CLAUDE.md', '# C\n'],
            ['docs/x.md', '# x\n'],
            ['docs/y.md', '# y\n'],
          ]),
        }),
        /docs\/x\.md is reachable from nothing/,
      ),
  ],

  // D11 ─ a repo against its profile, with the profiles as data
  [
    'D11 clean: an app repo filling all six',
    () => finds(run('D11', { name: 'x', profiles: profiles({ x: 'app' }), files: app }), null),
  ],
  [
    'D11 a missing slot, naming the repo, profile and slot',
    () =>
      finds(
        run('D11', { name: 'x', profiles: profiles({ x: 'app' }), files: noDesign }),
        /x: profile `app` requires STRUCTURE \(how it is built\), and no tracked \*\.md fills it/,
      ),
  ],
  [
    'D11 the same tree passes as content',
    () =>
      finds(run('D11', { name: 'x', profiles: profiles({ x: 'content' }), files: noDesign }), null),
  ],
  [
    'D11 a root file filling no slot',
    () =>
      finds(
        run('D11', {
          name: 'x',
          profiles: profiles({ x: 'app' }),
          files: new Map([...app, ['SETUP.md', '# S\n']]),
        }),
        /x: SETUP\.md fills no slot/,
      ),
  ],
  [
    'D11 front matter fills a slot the name does not',
    () =>
      finds(
        run('D11', {
          name: 'x',
          profiles: profiles({ x: 'app' }),
          files: new Map([...noDesign, ['SETUP.md', `# S\n${FM('STRUCTURE')}`]]),
        }),
        null,
      ),
  ],
  [
    'D11 an unknown slot in front matter',
    () =>
      finds(
        run('D11', {
          name: 'x',
          profiles: profiles({ x: 'app' }),
          files: new Map([...app, ['docs/n.md', `# N\n${FM('NOTES')}`]]),
        }),
        /x: docs\/n\.md declares slot `NOTES`/,
      ),
  ],
  [
    'D11 a generated root file needs no slot',
    () =>
      finds(
        run('D11', {
          name: 'x',
          profiles: profiles({ x: 'app' }),
          files: new Map([...app, ['RULES.md', '# R\n<!-- GENERATED by a script -->\n']]),
        }),
        null,
      ),
  ],
  [
    'D11 a repo with no profile names the table',
    () =>
      finds(
        run('D11', { name: 'x', profiles: profiles({}), files: app }),
        /x has no profile: add it to ESTATE in scripts\/doctor-profiles\.mjs/,
      ),
  ],
  [
    "D11 a sibling's gap is reported and not gated",
    () => {
      const r = run('D11', {
        name: 'x',
        profiles: profiles({ x: 'app', y: 'app' }),
        files: app,
        repos: [{ name: 'y', root: '/y', files: noDesign }],
      });
      const gated = finds(r, null);
      return gated === true
        ? says(
            r.report,
            /y is `app`: 1 gap\(s\), NOT GATED here[\s\S]*y: profile `app` requires STRUCTURE/,
          )
        : gated;
    },
  ],

  // D12 ─ front matter missing, too old, or newer than the file
  [
    'D12 missing front matter',
    () => finds(run('D12', { files: new Map([['A.md', '# A\n']]) }), /A\.md has no front matter/),
  ],
  [
    'D12 past its slot age',
    () =>
      finds(
        run('D12', { files: new Map([['A.md', `# A\n${FM('CONTEXT', '2026-05-01')}`]]) }),
        /last reviewed 2026-05-01, \d+ days ago, past CONTEXT's 90/,
      ),
  ],
  [
    'D12 newer than its last commit',
    () =>
      finds(
        run('D12', {
          files: new Map([['A.md', `# A\n${FM('STRUCTURE', '2026-09-22')}`]]),
          gitDate: () => '2026-09-20',
        }),
        /last-reviewed 2026-09-22 is newer than its last commit 2026-09-20/,
      ),
  ],
  [
    'D12 a dated audit report needs none',
    () => finds(run('D12', { files: new Map([['docs/audits/2026-09-19-x.md', '# r\n']]) }), null),
  ],
  [
    'D12 a configured exemption needs none',
    () =>
      finds(
        run('D12', {
          files: new Map([['skills/s/SKILL.md', '# s\n']]),
          config: { noFrontMatter: [['^skills/', 'plugin payload']] },
        }),
        null,
      ),
  ],

  // D7 ─ the always-loaded text against alwaysLoaded.maxKiB
  [
    'D7 under the limit, reporting each part',
    () =>
      says(
        run('D7', { files: new Map([['CLAUDE.md', '# C\nrule\n']]), globals: [], memory: 'm\n' })
          .report,
        /^always-loaded 0\.0 KiB of 16 — CLAUDE\.md \(injected\) 0\.0, MEMORY\.md 0\.0$/,
      ),
  ],
  [
    'D7 over the default 16 KiB names the total, the limit and every part',
    () =>
      finds(
        run('D7', {
          files: new Map([['CLAUDE.md', '# C\n']]),
          globals: [],
          memory: 'm'.repeat(17 * 1024),
        }),
        /always-loaded text is 17\.0 KiB, over alwaysLoaded\.maxKiB 16 \(CLAUDE\.md \(injected\) 0\.0, MEMORY\.md 17\.0\)/,
      ),
  ],
  [
    'D7 a configured limit replaces the default',
    () =>
      finds(
        run('D7', {
          files: new Map([['CLAUDE.md', '# C\n']]),
          globals: [],
          memory: 'm'.repeat(2048),
          config: { alwaysLoaded: { maxKiB: 1 } },
        }),
        /over alwaysLoaded\.maxKiB 1 \(/,
      ),
  ],
  [
    'D7 counts a global rule with no paths and skips one scoped by paths',
    () =>
      finds(
        run('D7', {
          files: new Map(),
          memory: null,
          config: { alwaysLoaded: { maxKiB: 1 } },
          globals: [
            { path: '~/.claude/rules/a.md', dir: '/g', text: 'a'.repeat(1500) },
            {
              path: '~/.claude/rules/b.md',
              dir: '/g',
              text: `---\npaths:\n  - "src/**"\n---\n${'b'.repeat(1500)}`,
            },
          ],
        }),
        /1\.5 KiB, over alwaysLoaded\.maxKiB 1 \(CLAUDE\.md \(injected\) 0\.0, ~\/\.claude\/rules\/a\.md 1\.5\)/,
      ),
  ],
  [
    'D7 counts a project rule with no paths',
    () =>
      finds(
        run('D7', {
          files: new Map([['.claude/rules/p.md', 'p'.repeat(2048)]]),
          memory: null,
          config: { alwaysLoaded: { maxKiB: 1 } },
        }),
        /\.claude\/rules\/p\.md 2\.0\)/,
      ),
  ],
  [
    'D7 counts what the SessionStart hooks print, and how many ran',
    () =>
      finds(
        run('D7', {
          files: new Map(),
          memory: null,
          sessionStart: 's'.repeat(2048),
          sessionStartHooks: 3,
          config: { alwaysLoaded: { maxKiB: 1 } },
        }),
        /SessionStart output \(3 hook\(s\)\) 2\.0\)/,
      ),
  ],
  // The positive control for the SessionStart term: a real repo and a real home, so a
  // zero from a hook that never ran cannot pass for a clean one.
  [
    'SessionStart: the repo hooks run with the payload on stdin, and are counted',
    () => {
      const root = mkdtempSync(join(tmpdir(), 'doctor-ss-'));
      const home = mkdtempSync(join(tmpdir(), 'doctor-ss-home-'));
      try {
        mkdirSync(join(root, '.claude'));
        writeFileSync(
          join(root, '.claude', 'settings.json'),
          JSON.stringify({
            hooks: {
              SessionStart: [
                {
                  hooks: [
                    {
                      type: 'command',
                      command: 'node -e "process.stdout.write(\'x\'.repeat(300))"',
                    },
                    { type: 'command', command: 'cat' },
                  ],
                },
              ],
            },
          }),
        );
        const out = sessionStartOutput(root);
        return (
          (out.hooks === 2 &&
            out.text.startsWith('x'.repeat(300)) &&
            out.text.includes('"hook_event_name":"SessionStart"')) ||
          `wanted 2 hooks, 300 bytes then the payload; got ${out.hooks} hooks, ${JSON.stringify(out.text.slice(0, 80))}`
        );
      } finally {
        rmSync(root, { recursive: true, force: true });
        rmSync(home, { recursive: true, force: true });
      }
    },
  ],
  [
    'SessionStart: no settings file is zero hooks, said as zero',
    () => {
      const root = mkdtempSync(join(tmpdir(), 'doctor-ss-'));
      const home = mkdtempSync(join(tmpdir(), 'doctor-ss-home-'));
      try {
        const out = sessionStartOutput(root);
        return (
          (out.hooks === 0 && out.text === '') ||
          `wanted 0 hooks and no text, got ${out.hooks} and ${JSON.stringify(out.text)}`
        );
      } finally {
        rmSync(root, { recursive: true, force: true });
        rmSync(home, { recursive: true, force: true });
      }
    },
  ],

  // D13 ─ retention, per report
  [
    'D13 clean: an open old report stays',
    () => finds(run('D13', reports([...newest, ['2026-09-01-old.md', R(false)]])), null),
  ],
  [
    'D13 a closed old report that has not moved, naming it',
    () =>
      finds(
        run('D13', reports([...newest, ['2026-09-01-old.md', R(true)]])),
        /docs\/audits\/2026-09-01-old\.md: every one of its 2 confirmed findings carries an Outcome line .* should have moved to docs\/audits\/archive\//,
      ),
  ],
  [
    'D13 a closed report among the newest three stays',
    () => finds(run('D13', reports([['2026-09-20-a.md', R(true)], ...newest.slice(1)])), null),
  ],
  [
    "D13 the third date's ties are all kept",
    () => finds(run('D13', reports([...newest, ['2026-09-20-z.md', R(true)]])), null),
  ],
  [
    'D13 a closed report in the archive is clean',
    () => finds(run('D13', reports([...newest, ['archive/2026-09-01-old.md', R(true)]])), null),
  ],
  [
    'D13 an archived report with an open finding',
    () =>
      finds(
        run('D13', reports([...newest, ['archive/2026-09-01-old.md', R(false)]])),
        /archive\/2026-09-01-old\.md: archived with 2 confirmed finding\(s\) and no Outcome line, first at line 3: "C1\. wrong"/,
      ),
  ],
  [
    'D13 an archived report among the newest three',
    () =>
      finds(
        run('D13', reports([...newest.slice(1), ['archive/2026-09-23-d.md', R(true)]])),
        /archive\/2026-09-23-d\.md: archived, and it is among the newest three/,
      ),
  ],
  [
    'D13 an unreadable old report stays, and never moves',
    () =>
      finds(
        run(
          'D13',
          reports([
            ...newest,
            ['2026-09-01-old.md', '# R\n## F-1 (HIGH) wrong\n**Outcome:** fixed\n'],
          ]),
        ),
        null,
      ),
  ],
  [
    'D13 report: an archived closed report reads "archived, closed", and a draft reads "do not archive"',
    () => {
      const r = run(
        'D13',
        reports([
          ...newest,
          ['archive/2026-09-01-old.md', R(true)],
          ['2026-09-02-draft.md', '# R\nprose\n'],
        ]),
      );
      const ok =
        /2026-09-02-draft\.md: kept: no readable finding, do not archive[\s\S]*archive\/2026-09-01-old\.md: archived, closed/.test(
          r.report,
        ) && !/eligible to move/.test(r.report);
      return ok || `wanted the two new verdicts and no "eligible to move", got: ${r.report}`;
    },
  ],
  [
    'D13 an unreadable archived report fails',
    () =>
      finds(
        run('D13', reports([...newest, ['archive/2026-09-01-old.md', '# R\nprose\n']])),
        /archived with no readable confirmed finding/,
      ),
  ],
  [
    'D13 the positive control: nothing parsed anywhere',
    () =>
      finds(
        run('D13', reports(newest.map(([f]) => [f, '# R\nprose\n']))),
        /no confirmed finding was read in any of 3 report\(s\)/,
      ),
  ],
  [
    "D13 a Suspicion's Outcome does not close a Confirmed finding",
    () =>
      finds(
        run(
          'D13',
          reports([
            ...newest,
            [
              '2026-09-01-old.md',
              '# R\n## Confirmed\n### C1. wrong\n## Suspicions\n### S1. x\n**Outcome:** fixed\n',
            ],
          ]),
        ),
        null,
      ),
  ],
  [
    'D13 reads both section shapes and skips a fence',
    () => {
      const got = confirmedFindings(
        '## CONFIRMED (2)\n### C1. a\n**Outcome (appended 2026-09-09):** **Fixed**\n### C2. b\n' +
          '## Findings — two\n### F1 — c\n```\n### not a finding\n```\n',
      )
        .map((f) => `${f.title}:${f.outcome}`)
        .join('|');
      return got === 'C1. a:true|C2. b:false|F1 — c:false' || `got ${got}`;
    },
  ],

  // D14 ─ every path a global rule file cites resolves
  [
    'D14 clean: sibling, home, repo-qualified and line citations',
    () =>
      finds(
        run(
          'D14',
          g14('see `b.md`, `~/.claude/hooks/x.py`, example-app/DECISIONS.md:5 and DECISIONS.md\n'),
        ),
        null,
      ),
  ],
  [
    'D14 a dead repo-qualified path, naming the rule file, line and path',
    () =>
      finds(
        run('D14', g14('a\nexample-app/docs/LEDGER.md is where it went\n')),
        /~\/\.claude\/rules\/a\.md:2 cites example-app\/docs\/LEDGER\.md, which resolves nowhere/,
      ),
  ],
  [
    'D14 a dead home path',
    () =>
      finds(
        run('D14', g14('`~/.claude/hooks/gone.py`\n')),
        /cites ~\/\.claude\/hooks\/gone\.py, which resolves nowhere/,
      ),
  ],
  [
    'D14 a line past the end',
    () =>
      finds(
        run('D14', g14('example-app/DECISIONS.md:99\n')),
        /cites example-app\/DECISIONS\.md:99, and that file has 6 lines/,
      ),
  ],
  [
    'D14 a URL is not a path',
    () => finds(run('D14', g14('https://example.com/gone/x.md and b.md\n')), null),
  ],
  [
    'D14 no ~/.claude says UNVERIFIED',
    () => finds(run('D14', { globals: null }), /D14 is UNVERIFIED/),
  ],
  [
    'D14 the positive control: files read, no path in any',
    () => finds(run('D14', g14('no paths here\n')), /pattern matched nothing/),
  ],
  [
    'D14 names the heading a line citation lands under',
    () => says(run('D14', g14('example-app/DECISIONS.md:5\n')).report, /lands under "two"/),
  ],
  [
    'D14 extracts paths and skips a URL',
    () => {
      const got = citations('`a/b.md:12`, x.ts and https://example.com/z.md')
        .map((c) => c.token)
        .join(' ');
      return got === 'a/b.md:12 x.ts' || `got ${got}`;
    },
  ],

  // D16 ─ a retracted claim still asserted
  [
    'D16 clean',
    () =>
      finds(run('D16', { files: A('This read *the gate has nine steps* until today.\n') }), null),
  ],
  [
    'D16 still asserted, naming both lines',
    () =>
      finds(
        run('D16', {
          files: A(
            'This read *the gate has nine steps* until today.\n\nThe gate has nine steps.\n',
          ),
        }),
        /A\.md:\d+ still asserts "the gate has nine steps", which A\.md:\d+ retracted/,
      ),
  ],

  // D17 ─ a check that has stopped counting is caught
  ['D17 clean', () => finds(d17(), null)],
  [
    'D17 catches a blind D10',
    () => finds(d17(blind('D10')), /D10 .* found nothing in its planted defect/),
  ],
  [
    'D17 catches a blind D11',
    () => finds(d17(blind('D11')), /D11 .* found nothing in its planted defect/),
  ],
  [
    'D17 catches a blind D13',
    () => finds(d17(blind('D13')), /D13 .* found nothing in its planted defect/),
  ],
  [
    'D17 catches a blind D14',
    () => finds(d17(blind('D14')), /D14 .* found nothing in its planted defect/),
  ],

  // A linked worktree is the same repo: its name and its sibling folder come
  // from the main checkout, never from the worktree's own folder.
  [
    'a git worktree takes its name and sibling folder from the main checkout',
    () => {
      const dev = realpathSync(mkdtempSync(join(tmpdir(), 'doctor-worktree-')));
      try {
        const repo = join(dev, 'some-app');
        mkdirSync(repo);
        const git = (cwd, ...a) => execFileSync('git', a, { cwd, stdio: 'ignore' });
        git(repo, 'init', '-q');
        git(
          repo,
          '-c',
          'user.name=t',
          '-c',
          'user.email=t@t',
          'commit',
          '-qm',
          't',
          '--allow-empty',
        );
        const wt = join(repo, '.claude', 'worktrees', 'lane-7');
        git(repo, 'worktree', 'add', '-q', '-b', 'lane-7', wt);
        const ctx = context(wt);
        const got = `name ${ctx.name}, reposRoot ${ctx.reposRoot}, root ${ctx.root}`;
        return (
          (ctx.name === 'some-app' && ctx.reposRoot === dev && ctx.root === wt) ||
          `wanted name some-app, reposRoot ${dev}, root ${wt}; got ${got}`
        );
      } finally {
        rmSync(dev, { recursive: true, force: true });
      }
    },
  ],

  // line numbers survive comment stripping
  [
    'blankComments keeps line numbers',
    () => {
      const lines = blankComments('a\n<!--\nb\n-->\nc\n').split('\n');
      return (lines.length === 6 && lines[4] === 'c') || `got ${JSON.stringify(lines)}`;
    },
  ],
  [
    'blankComments blanks a comment line identical to a later live one',
    () => {
      const got = JSON.stringify(blankComments('same\n<!--\nsame\n-->\nsame').split('\n'));
      return got === '["same","","","","same"]' || `got ${got}`;
    },
  ],
];

let failed = 0;
for (const [name, fn] of cases) {
  let r;
  try {
    r = fn();
  } catch (e) {
    r = `threw ${e.stack ?? e}`;
  }
  if (r === true) continue;
  failed++;
  console.error(`FAIL: ${name}\n        ${r}`);
}
if (failed) {
  console.error(
    `\ndoctor.selftest: ${failed} of ${cases.length} cases did not behave as required.`,
  );
  process.exit(1);
}
console.log(`doctor.selftest: ${cases.length}/${cases.length} cases behaved as required.`);
