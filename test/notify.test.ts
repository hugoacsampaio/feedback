import { describe, expect, it } from 'vitest';
// The poller's own source, as text. Imported rather than read from disk: these
// tests run inside workerd, which has no filesystem to read it from.
import notifySource from '../scripts/notify.ts?raw';
import {
  decide,
  describeAge,
  isStale,
  parseMarker,
  renderDigestComment,
  renderIssueBody,
  renderNag,
  renderUrgentComment,
  STALE_HOURS,
  toLanes,
  type IssueState,
  type Summary,
  type SummaryGroup,
} from '../scripts/lib/notify.ts';

/**
 * The alert channel's decisions, which otherwise only ever run on a cron at an
 * hour nobody is watching.
 *
 * The two that matter most are the two that kill a notification channel: one
 * that buzzes about the same thing repeatedly, and one that goes silent without
 * saying so. Both have a test here.
 */

const HOUR = 3_600_000;
const NOW = 1_800_000_000_000;

function group(partial: Partial<SummaryGroup> = {}): SummaryGroup {
  return {
    app: 'example-app',
    kind: 'bug',
    status: 'new',
    count: 1,
    oldestCreatedAt: NOW - HOUR,
    ...partial,
  };
}

function summary(...groups: SummaryGroup[]): Summary {
  return { generatedAt: NOW, groups };
}

const noIssue: IssueState = { number: null, body: null };
function openIssue(urgent: number): IssueState {
  return { number: 7, body: `some text\n<!-- feedback-alert urgent=${urgent} -->` };
}

describe('the two lanes', () => {
  it('sorts bugs into the lane that interrupts and everything else into the one that waits', () => {
    const lanes = toLanes(
      summary(
        group({ kind: 'bug', count: 2 }),
        group({ kind: 'recommend', count: 5 }),
        group({ kind: 'praise', count: 1 }),
        group({ kind: 'complaint', count: 1 }),
      ),
    );

    expect(lanes.urgent.total).toBe(2);
    expect(lanes.calm.total).toBe(7);
  });

  it('adds up the statuses of one kind, because "2 bugs open" is the sentence', () => {
    const lanes = toLanes(
      summary(
        group({ kind: 'bug', status: 'new', count: 2, oldestCreatedAt: NOW - 5 * HOUR }),
        group({ kind: 'bug', status: 'triaged', count: 3, oldestCreatedAt: NOW - 50 * HOUR }),
      ),
    );

    expect(lanes.urgent.lines).toHaveLength(1);
    expect(lanes.urgent.lines[0]?.count).toBe(5);
    // The oldest of the two, not the oldest of the last one seen.
    expect(lanes.urgent.lines[0]?.oldestCreatedAt).toBe(NOW - 50 * HOUR);
  });

  it('keeps each app on its own line', () => {
    const lanes = toLanes(
      summary(group({ app: 'beta' }), group({ app: 'alpha' }), group({ app: 'alpha' })),
    );

    expect(lanes.urgent.lines.map((l) => l.app)).toEqual(['alpha', 'beta']);
  });

  it('has no oldest when it is empty', () => {
    expect(toLanes(summary()).urgent.oldestCreatedAt).toBeNull();
    expect(isStale(toLanes(summary()).urgent, NOW)).toBe(false);
  });

  it('calls the urgent lane stale only once it has sat the full window', () => {
    const fresh = toLanes(summary(group({ oldestCreatedAt: NOW - (STALE_HOURS - 1) * HOUR })));
    const stale = toLanes(summary(group({ oldestCreatedAt: NOW - STALE_HOURS * HOUR })));

    expect(isStale(fresh.urgent, NOW)).toBe(false);
    expect(isStale(stale.urgent, NOW)).toBe(true);
  });
});

describe('describeAge', () => {
  it('rounds down and stays coarse', () => {
    expect(describeAge(NOW - 60_000, NOW)).toBe('just now');
    expect(describeAge(NOW - HOUR, NOW)).toBe('1 hour');
    expect(describeAge(NOW - 5 * HOUR, NOW)).toBe('5 hours');
    expect(describeAge(NOW - 47 * HOUR, NOW)).toBe('47 hours');
    expect(describeAge(NOW - 72 * HOUR, NOW)).toBe('3 days');
  });

  it('does not report a negative age when the clocks disagree', () => {
    expect(describeAge(NOW + HOUR, NOW)).toBe('just now');
  });
});

describe('the terminal nag', () => {
  it('says nothing at all when nothing is waiting', () => {
    expect(renderNag(toLanes(summary()), NOW)).toEqual([]);
  });

  it('leads with the urgent lane when there is one', () => {
    const lines = renderNag(toLanes(summary(group({ count: 2 }))), NOW);
    expect(lines[0]).toContain('needs you');
    expect(lines.join('\n')).toContain('2 bugs');
  });

  it('does not claim anything needs you when only tips are waiting', () => {
    const lines = renderNag(toLanes(summary(group({ kind: 'recommend', count: 4 }))), NOW);
    expect(lines[0]).not.toContain('needs you');
    expect(lines.join('\n')).toContain('4 recommendations');
  });

  it('counts one of something in the singular', () => {
    const lines = renderNag(toLanes(summary(group({ count: 1 }))), NOW);
    expect(lines.join('\n')).toContain('1 bug');
    expect(lines.join('\n')).not.toContain('1 bugs');
  });
});

describe('the issue body', () => {
  it('carries the urgent count forward so the next run can compare', () => {
    const body = renderIssueBody(toLanes(summary(group({ count: 3 }))), NOW);
    expect(parseMarker(body)).toBe(3);
  });

  it('round-trips a zero rather than reading as absent', () => {
    const body = renderIssueBody(toLanes(summary(group({ kind: 'recommend' }))), NOW);
    expect(parseMarker(body)).toBe(0);
  });

  it('reads no marker out of a body that has none', () => {
    expect(parseMarker('a person wrote this issue by hand')).toBeNull();
    expect(parseMarker(null)).toBeNull();
  });

  it('warns when the urgent lane has gone stale', () => {
    const stale = toLanes(summary(group({ oldestCreatedAt: NOW - 100 * HOUR })));
    expect(renderIssueBody(stale, NOW)).toContain(`more than ${STALE_HOURS} hours`);
  });

  it('does not warn about a queue that is merely non-empty', () => {
    const fresh = toLanes(summary(group({ oldestCreatedAt: NOW - HOUR })));
    expect(renderIssueBody(fresh, NOW)).not.toContain('more than');
  });
});

describe('what the poller decides to do', () => {
  const twoBugs = toLanes(summary(group({ count: 2 })));
  const threeBugs = toLanes(summary(group({ count: 3 })));
  const empty = toLanes(summary());

  it('opens an issue when something is waiting and none is open', () => {
    expect(decide(twoBugs, noIssue, 'urgent').do).toBe('open');
  });

  it('does not comment on the issue it just opened', () => {
    // Creating the issue is the notification. A create plus a comment is two
    // buzzes for one event, and that is how a channel earns a mute.
    expect(decide(twoBugs, noIssue, 'urgent').do).not.toBe('announce');
  });

  it('stays quiet when the same bugs are still there', () => {
    expect(decide(twoBugs, openIssue(2), 'urgent').do).toBe('update');
  });

  it('stays quiet when the queue has shrunk', () => {
    expect(decide(twoBugs, openIssue(5), 'urgent').do).toBe('update');
  });

  it('announces only when the urgent lane grew', () => {
    const action = decide(threeBugs, openIssue(2), 'urgent');
    expect(action.do).toBe('announce');
    expect(action).toMatchObject({ previousUrgent: 2 });
  });

  it('does not announce a recommendation arriving', () => {
    const bugPlusTip = toLanes(
      summary(group({ count: 2 }), group({ kind: 'recommend', count: 9 })),
    );
    expect(decide(bugPlusTip, openIssue(2), 'urgent').do).toBe('update');
  });

  it('closes the issue once the queue is clear', () => {
    expect(decide(empty, openIssue(2), 'urgent').do).toBe('close');
  });

  it('does nothing when the queue is clear and no issue is open', () => {
    expect(decide(empty, noIssue, 'urgent').do).toBe('nothing');
  });

  it('posts the digest on the weekly run', () => {
    const tips = toLanes(summary(group({ kind: 'recommend', count: 6 })));
    expect(decide(tips, openIssue(0), 'digest').do).toBe('digest');
  });

  it('opens rather than digests when no issue is open, even on the weekly run', () => {
    const tips = toLanes(summary(group({ kind: 'recommend', count: 6 })));
    expect(decide(tips, noIssue, 'digest').do).toBe('open');
  });

  it('announces on a first poll against an issue somebody wrote by hand', () => {
    // No marker means no previous count, so there is nothing to have grown.
    // Updating is the safe read: a phantom buzz about bugs that were already
    // there is exactly the noise this design exists to avoid.
    expect(decide(twoBugs, { number: 7, body: 'hand-written' }, 'urgent').do).toBe('update');
  });
});

describe('the comments', () => {
  it('counts new arrivals, not the whole queue', () => {
    const comment = renderUrgentComment(toLanes(summary(group({ count: 5 }))), 3, NOW);
    expect(comment).toContain('2 new bugs');
  });

  it('says one in the singular', () => {
    const comment = renderUrgentComment(toLanes(summary(group({ count: 1 }))), 0, NOW);
    expect(comment).toContain('A new bug just arrived');
  });

  it('renders nothing for a week with no tips in it', () => {
    expect(renderDigestComment(toLanes(summary(group({ count: 2 }))), NOW)).toBe('');
  });

  it('points at the subject filter, which is how a pile of tips gets read', () => {
    const tips = toLanes(summary(group({ kind: 'recommend', count: 6 })));
    expect(renderDigestComment(tips, NOW)).toContain('--subject');
  });

  it('shows totals and the oldest age, and never an app id', () => {
    const lanes = toLanes(
      summary(
        group({ app: 'secret-app', kind: 'bug', count: 2, oldestCreatedAt: NOW - 5 * HOUR }),
        group({ app: 'hidden-app', kind: 'recommend', count: 4, oldestCreatedAt: NOW - 3 * HOUR }),
      ),
    );
    const body = renderIssueBody(lanes, NOW);
    expect(body).toContain('2 waiting - oldest 5 hours');
    expect(body).toContain('4 waiting - oldest 3 hours');
    const digest = renderDigestComment(lanes, NOW);
    expect(digest).toContain('4 waiting - oldest 3 hours');
    const urgent = renderUrgentComment(lanes, 0, NOW);
    expect(urgent).toContain('2 waiting - oldest 5 hours');
    for (const text of [body, digest, urgent]) {
      expect(text).not.toContain('secret-app');
      expect(text).not.toContain('hidden-app');
    }
  });
});

describe('what the alert channel is allowed to know', () => {
  it('asks only for counts, never for what people wrote', () => {
    // The whole reason `GET /reports/summary` exists. A poller that fetched the
    // list route instead would pull report bodies, page URLs and reporter
    // emails into a runner whose logs I do not control and cannot delete — so
    // the endpoint it calls is asserted rather than trusted to stay put.
    //
    // This assertion reads source, so it also matches comments. That is a
    // feature and a trap in one: it caught this file's own first draft. Keep
    // prose in `scripts/notify.ts` naming the forbidden route rather than
    // spelling it.
    expect(notifySource).toContain('/reports/summary');
    expect(notifySource.match(/\/reports(?!\/summary)/g)).toBeNull();
  });
});
