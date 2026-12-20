/**
 * The six document slots and the three repo profiles, as data the doctor reads.
 *
 * ── Why this is its own file ───────────────────────────────────────────────
 *
 * Until C9 (2026-09-23) the slots lived as a literal inside `doctor.mjs` and the
 * profiles lived only as prose in another repo's `DECISIONS.md`, so D11 could
 * print a table and could not compare it against anything. A profile written in
 * prose is a standard nobody's check reads. Here it is the input D11 gates on.
 *
 * ── The slots ──────────────────────────────────────────────────────────────
 *
 * Every tracked document fills exactly one. `maxAge` is how many days a
 * document in that slot may go without a review before D12 fails it; `null`
 * means the slot is append-only (a log is never stale, only incomplete).
 */
export const SLOTS = {
  ENTRY: { maxAge: 180, holds: 'how to get in and get it running' },
  CONTEXT: { maxAge: 90, holds: 'what a session needs before touching anything' },
  CONSTRAINTS: { maxAge: 90, holds: 'what must be true' },
  STRUCTURE: { maxAge: 180, holds: 'how it is built' },
  WORK: { maxAge: null, holds: 'what is being done' },
  HISTORY: { maxAge: null, holds: 'why it is as it is, and what has gone wrong' },
};

/**
 * ── The profiles ───────────────────────────────────────────────────────────
 *
 * The slots a repo of each kind must fill. A profile is a floor: a content repo
 * that also carries a CONSTRAINTS document breaks nothing.
 *
 *   app      a deployed application: all six
 *   content  a repo of authored content: no STRUCTURE (nothing is built) and
 *            no CONSTRAINTS of its own
 *   tooling  dotfiles and scripts: ENTRY only, because forcing more creates
 *            files nobody writes
 */
export const PROFILES = {
  app: ['ENTRY', 'CONTEXT', 'CONSTRAINTS', 'STRUCTURE', 'WORK', 'HISTORY'],
  content: ['ENTRY', 'CONTEXT', 'WORK', 'HISTORY'],
  tooling: ['ENTRY'],
};

/**
 * ── Which repo is which ────────────────────────────────────────────────────
 *
 * Keyed by the repo's directory name. A repo missing here fails D11 in its own
 * tree, naming this table, so a new repo cannot arrive without a profile.
 */
export const ESTATE = {
  feedback: 'app',
  'example-app': 'app',
  'example-guides': 'content',
  'example-tooling': 'tooling',
};

/**
 * ── The slot a root file fills when it carries no front matter ─────────────
 *
 * Front matter wins wherever it exists. This is the fallback that lets D11 read
 * a repo nobody has retrofitted, so its gap list is computed from the tree and
 * never from a table somebody typed. A root `*.md` named here fills that slot;
 * one named nowhere and carrying no front matter fills none, which is a gap.
 *
 * `PROMPT.md` is the original brief. The brief is CONSTRAINTS: it is what the
 * app must do, in the owner's words.
 */
export const SLOT_BY_NAME = {
  'README.md': 'ENTRY',
  'CLAUDE.md': 'CONTEXT',
  'REQUIREMENTS.md': 'CONSTRAINTS',
  'RULINGS.md': 'CONSTRAINTS',
  'UX-INTENT.md': 'CONSTRAINTS',
  'AUTHORING.md': 'CONSTRAINTS',
  'PROMPT.md': 'CONSTRAINTS',
  'DESIGN.md': 'STRUCTURE',
  'TODO.md': 'WORK',
  'TODO-shipped.md': 'HISTORY',
  'DECISIONS.md': 'HISTORY',
  'DECISIONS-archive.md': 'HISTORY',
  'CHANGELOG.md': 'HISTORY',
};

/**
 * ── The size target for `CLAUDE.md` ────────────────────────────────────────
 *
 * The one figure, in non-blank lines a session actually receives: comments are
 * stripped first, as D8 counts them. D8 reports against it and never fails.
 *
 * Until v2.2.8 there were three: `templates/HOW-TO-USE.md` said ~150 lines,
 * `templates/CLAUDE.md` said its shared agreements were about 130, and D8 had
 * none. The template alone injected 284 lines on 2026-10-10, so neither prose
 * figure could be met by a repo that copied it. 400 is the template plus about
 * a hundred lines for a repo's own map, traps and gate. Prose elsewhere names
 * this constant and never repeats the number.
 */
export const CLAUDE_MD_TARGET = 400;
