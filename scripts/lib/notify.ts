/**
 * The alert channel's brain: what is waiting, which lane it is in, and what to
 * say about it. Pure functions only — no `fetch`, no `node:*`, no GitHub. The
 * shells in `scripts/nag.ts` and `scripts/notify.ts` do the talking.
 *
 * Nothing here ever sees a report body. It is fed `GET /reports/summary`, which
 * returns counts, and that is the reason the alert can run somewhere I do not
 * control the logs of. If this file ever needs `GET /reports` to do its job,
 * something has gone wrong with the design rather than with this file.
 */

import { isUrgent, type Kind, type Status } from '../../src/lib/schema.ts';

export interface SummaryGroup {
  app: string;
  kind: Kind;
  status: Status;
  count: number;
  oldestCreatedAt: number;
}

export interface Summary {
  generatedAt: number;
  groups: SummaryGroup[];
}

export interface LaneLine {
  app: string;
  kind: Kind;
  count: number;
  oldestCreatedAt: number;
}

export interface Lane {
  total: number;
  lines: LaneLine[];
  /** Null when the lane is empty; there is no oldest of nothing. */
  oldestCreatedAt: number | null;
}

export interface Lanes {
  urgent: Lane;
  calm: Lane;
}

/**
 * Collapses `status` away: "2 bugs open" is the sentence, and whether they are
 * `new` or `triaged` is a triage detail that belongs in the CLI, not in a push
 * notification. Sorted by app then kind so the same queue renders the same way
 * every poll — an issue body that reshuffles itself looks like it changed.
 */
export function toLanes(summary: Summary): Lanes {
  const urgent = new Map<string, LaneLine>();
  const calm = new Map<string, LaneLine>();

  for (const group of summary.groups) {
    const into = isUrgent(group.kind) ? urgent : calm;
    const key = `${group.app} ${group.kind}`;
    const existing = into.get(key);
    if (existing === undefined) {
      into.set(key, {
        app: group.app,
        kind: group.kind,
        count: group.count,
        oldestCreatedAt: group.oldestCreatedAt,
      });
    } else {
      existing.count += group.count;
      existing.oldestCreatedAt = Math.min(existing.oldestCreatedAt, group.oldestCreatedAt);
    }
  }

  return { urgent: toLane(urgent), calm: toLane(calm) };
}

function toLane(map: Map<string, LaneLine>): Lane {
  const lines = [...map.values()].sort(
    (a, b) => a.app.localeCompare(b.app) || a.kind.localeCompare(b.kind),
  );
  return {
    total: lines.reduce((sum, line) => sum + line.count, 0),
    lines,
    oldestCreatedAt:
      lines.length === 0 ? null : Math.min(...lines.map((line) => line.oldestCreatedAt)),
  };
}

const PLURALS: Record<Kind, [one: string, many: string]> = {
  bug: ['bug', 'bugs'],
  recommend: ['recommendation', 'recommendations'],
  praise: ['note of praise', 'notes of praise'],
  complaint: ['complaint', 'complaints'],
};

export function describeLine(line: LaneLine): string {
  const [one, many] = PLURALS[line.kind];
  return `${line.app} - ${line.count} ${line.count === 1 ? one : many}`;
}

/**
 * "3 days", "4 hours", "just now". Rounded down and deliberately coarse: this
 * number exists to answer "has this been sitting too long", and a notification
 * claiming 71.6 hours invites reading precision into a poll that runs every
 * fifteen minutes.
 */
export function describeAge(createdAt: number, now: number): string {
  const ms = Math.max(0, now - createdAt);
  const hours = Math.floor(ms / 3_600_000);
  if (hours < 1) return 'just now';
  if (hours < 48) return `${hours} ${hours === 1 ? 'hour' : 'hours'}`;
  const days = Math.floor(hours / 24);
  return `${days} days`;
}

/** Hours the urgent lane may sit before the alert calls it out by age. */
export const STALE_HOURS = 48;

export function isStale(lane: Lane, now: number): boolean {
  if (lane.oldestCreatedAt === null) return false;
  return now - lane.oldestCreatedAt >= STALE_HOURS * 3_600_000;
}

/* --- the terminal nag --- */

/**
 * What prints where I already work. Empty array when there is nothing waiting:
 * a nag that says "all clear" every time a shell opens is a nag that gets
 * silenced, and then the one that matters is silenced with it.
 */
export function renderNag(lanes: Lanes, now: number): string[] {
  if (lanes.urgent.total === 0 && lanes.calm.total === 0) return [];

  const lines: string[] = [];
  for (const line of lanes.urgent.lines) {
    lines.push(`  ${describeLine(line)} - oldest ${describeAge(line.oldestCreatedAt, now)}`);
  }
  if (lanes.calm.total > 0) {
    lines.push(`  ${lanes.calm.lines.map(describeLine).join(', ')}`);
  }
  lines.push('  run: npm run bugs');
  return [lanes.urgent.total > 0 ? 'feedback - needs you:' : 'feedback - waiting:', ...lines];
}

/* --- the GitHub issue --- */

export const ISSUE_TITLE = 'Feedback awaiting triage';
export const ISSUE_LABEL = 'feedback-alert';

/**
 * The urgent count from the last poll, carried in the issue body itself.
 *
 * State with nowhere else to live: a workflow run keeps nothing between runs,
 * and adding a store to hold one integer would be a database for a number I am
 * already writing down. Reading it back is what makes the difference between
 * "two bugs, the same two as an hour ago" and "a third one just arrived" — and
 * only the second should buzz a phone.
 */
export function renderMarker(urgentTotal: number): string {
  return `<!-- feedback-alert urgent=${urgentTotal} -->`;
}

export function parseMarker(body: string | null | undefined): number | null {
  if (typeof body !== 'string') return null;
  const match = /<!--\s*feedback-alert\s+urgent=(\d+)\s*-->/.exec(body);
  if (match?.[1] === undefined) return null;
  return Number(match[1]);
}

/** One lane as one line: how many are waiting and how old the oldest is. No app ids, no kinds. */
function describeLane(lane: Lane, now: number): string {
  const oldest =
    lane.oldestCreatedAt === null ? '' : ` - oldest ${describeAge(lane.oldestCreatedAt, now)}`;
  return `${lane.total} waiting${oldest}`;
}

export function renderIssueBody(lanes: Lanes, now: number): string {
  const out: string[] = [
    'Totals only - this issue never carries what anyone wrote, or which app it came from.',
    'Source: `GET /reports/summary`.',
    '',
  ];

  out.push('## Needs you', '');
  if (lanes.urgent.total === 0) {
    out.push('Nothing.', '');
  } else {
    out.push(`- **${describeLane(lanes.urgent, now)}**`);
    if (isStale(lanes.urgent, now)) {
      out.push('', `> Something here has been open more than ${STALE_HOURS} hours.`);
    }
    out.push('');
  }

  out.push('## Waiting, no rush', '');
  if (lanes.calm.total === 0) {
    out.push('Nothing.', '');
  } else {
    out.push(`- ${describeLane(lanes.calm, now)}`, '');
  }

  out.push(
    '---',
    '',
    'Read them with `npm run bugs`. Close this issue when the queue is clear -',
    'the next poll reopens it if anything is still waiting.',
    '',
    renderMarker(lanes.urgent.total),
  );
  return out.join('\n');
}

/**
 * The weekly digest comment. Separate from the body because a body edit
 * notifies nobody and a comment does — this is the calm lane's one interruption
 * a week, and it has to actually arrive. Totals only, like the body.
 */
export function renderDigestComment(lanes: Lanes, now: number): string {
  if (lanes.calm.total === 0) return '';
  return [
    `**This week's feedback** - ${describeLane(lanes.calm, now)}.`,
    '',
    'To see which apps and places: `npm run bugs -- --kind recommend`,',
    'or `npm run bugs -- --subject <place>` for somewhere specific.',
  ].join('\n');
}

export function renderUrgentComment(lanes: Lanes, previous: number, now: number): string {
  const arrived = lanes.urgent.total - previous;
  return [
    arrived === 1 ? '**A new bug just arrived.**' : `**${arrived} new bugs just arrived.**`,
    '',
    `Now ${describeLane(lanes.urgent, now)}.`,
    '',
    'Read it: `npm run bugs`',
  ].join('\n');
}

/* --- what the poller should do --- */

export type Action =
  | { do: 'nothing'; why: string }
  | { do: 'open'; why: string }
  | { do: 'update'; why: string }
  | { do: 'announce'; why: string; previousUrgent: number }
  | { do: 'digest'; why: string }
  | { do: 'close'; why: string };

export type Mode = 'urgent' | 'digest';

export interface IssueState {
  /** Null when no alert issue is open. */
  number: number | null;
  body: string | null;
}

/**
 * One decision function, so the two shells cannot disagree about when a phone
 * buzzes — and so every branch is exercised by a test rather than by a cron at
 * three in the morning.
 *
 * The rule that matters: a comment is posted only when the urgent lane has
 * GROWN. Two bugs that were two bugs an hour ago are the same two bugs, and
 * re-announcing them every fifteen minutes is how a channel becomes noise and
 * then becomes muted.
 */
export function decide(lanes: Lanes, issue: IssueState, mode: Mode): Action {
  const waiting = lanes.urgent.total > 0 || lanes.calm.total > 0;

  if (!waiting) {
    if (issue.number === null) return { do: 'nothing', why: 'queue empty, no issue open' };
    return { do: 'close', why: 'queue cleared' };
  }

  if (issue.number === null) {
    // Opening the issue is itself the notification, so nothing is announced on
    // top of it. A create plus an immediate comment is two buzzes for one event.
    return { do: 'open', why: 'something is waiting and no issue is open' };
  }

  if (mode === 'digest') return { do: 'digest', why: 'the weekly round-up' };

  const previous = parseMarker(issue.body);
  if (previous !== null && lanes.urgent.total > previous) {
    return { do: 'announce', why: 'the urgent lane grew', previousUrgent: previous };
  }

  return { do: 'update', why: 'refresh the counts without interrupting' };
}
