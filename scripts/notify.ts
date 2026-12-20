/**
 * The poller the GitHub Action runs. Reads counts, keeps one issue in step.
 *
 * Why this runs in GitHub Actions and not in the Worker: the Worker takes
 * cross-origin POSTs from every app I build, and its input boundary is the
 * whole of its attack surface. Putting a GitHub token with issue-write inside
 * it would add a credential to that boundary to solve a problem that does not
 * need to live there. Here the credential is `GITHUB_TOKEN`, scoped by the
 * workflow to this repository's issues and gone when the run ends.
 *
 * What it is allowed to know: `GET /reports/summary` only, which returns counts.
 * It must never call the list route that returns whole reports — those carry
 * bodies, page URLs and reporter emails, and pulling them into a runner would
 * put them in logs I do not control and cannot delete.
 *
 * `test/notify.test.ts` enforces that by reading this file and refusing any
 * reports path that is not the summary one. So the route it forbids is NAMED
 * here and not written out: a comment quoting the path would be matched by the
 * check warning about it, which is the trap CLAUDE.md describes under "describe
 * the shape, never write an instance of it". Measured 2026-09-13 — the first
 * version of this comment did exactly that and failed its own test.
 *
 * Exits 1 on a real failure, so a broken alert channel fails loudly in the
 * Actions log rather than going quietly silent — a notifier that stops working
 * without saying so is worse than no notifier, because it is trusted.
 */

import {
  decide,
  ISSUE_LABEL,
  ISSUE_TITLE,
  renderDigestComment,
  renderIssueBody,
  renderUrgentComment,
  toLanes,
  type IssueState,
  type Mode,
  type Summary,
} from './lib/notify.ts';

const GITHUB_API = 'https://api.github.com';

function required(name: string): string {
  const value = process.env[name];
  if (value === undefined || value === '') {
    console.error(`${name} is not set`);
    process.exit(1);
  }
  return value;
}

const feedbackUrl = required('FEEDBACK_URL').replace(/\/+$/, '');
const feedbackToken = required('FEEDBACK_TOKEN');
const githubToken = required('GITHUB_TOKEN');
const repo = required('GITHUB_REPOSITORY');
const mode: Mode = process.env['ALERT_MODE'] === 'digest' ? 'digest' : 'urgent';

async function github(pathname: string, init: RequestInit = {}): Promise<unknown> {
  const response = await fetch(`${GITHUB_API}${pathname}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${githubToken}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'content-type': 'application/json',
      ...init.headers,
    },
  });
  if (!response.ok) {
    // The status and the path, never the body: a GitHub error body can echo
    // what was sent, and what was sent is an issue body built from counts today
    // but is not guaranteed to stay that way by anything except this comment.
    console.error(`GitHub ${init.method ?? 'GET'} ${pathname} -> ${response.status}`);
    process.exit(1);
  }
  return response.status === 204 ? null : await response.json();
}

/* --- read the counts --- */

const summaryResponse = await fetch(`${feedbackUrl}/reports/summary`, {
  headers: { Authorization: `Bearer ${feedbackToken}` },
  signal: AbortSignal.timeout(10_000),
});

if (!summaryResponse.ok) {
  console.error(`GET /reports/summary -> ${summaryResponse.status}`);
  process.exit(1);
}

const lanes = toLanes((await summaryResponse.json()) as Summary);
const now = Date.now();

/* --- find the one open alert issue --- */

interface IssueJson {
  number: number;
  body: string | null;
}

const open = (await github(
  `/repos/${repo}/issues?state=open&labels=${ISSUE_LABEL}&per_page=1`,
)) as IssueJson[];

const issue: IssueState = {
  number: open[0]?.number ?? null,
  body: open[0]?.body ?? null,
};

const action = decide(lanes, issue, mode);
const body = renderIssueBody(lanes, now);

console.log(`urgent=${lanes.urgent.total} calm=${lanes.calm.total} mode=${mode}`);
console.log(`action=${action.do} (${action.why})`);

switch (action.do) {
  case 'nothing':
    break;

  case 'open': {
    const created = (await github(`/repos/${repo}/issues`, {
      method: 'POST',
      body: JSON.stringify({ title: ISSUE_TITLE, body, labels: [ISSUE_LABEL] }),
    })) as IssueJson;
    console.log(`opened #${created.number}`);
    break;
  }

  case 'update':
    await github(`/repos/${repo}/issues/${issue.number}`, {
      method: 'PATCH',
      body: JSON.stringify({ body }),
    });
    break;

  case 'announce': {
    // Body first, then the comment. If the run dies between the two, the next
    // poll sees the new marker and stays quiet — one missed buzz. The other
    // order risks announcing the same bugs on every poll forever.
    await github(`/repos/${repo}/issues/${issue.number}`, {
      method: 'PATCH',
      body: JSON.stringify({ body }),
    });
    await github(`/repos/${repo}/issues/${issue.number}/comments`, {
      method: 'POST',
      body: JSON.stringify({ body: renderUrgentComment(lanes, action.previousUrgent, now) }),
    });
    console.log(`announced on #${issue.number}`);
    break;
  }

  case 'digest': {
    await github(`/repos/${repo}/issues/${issue.number}`, {
      method: 'PATCH',
      body: JSON.stringify({ body }),
    });
    const comment = renderDigestComment(lanes, now);
    // Empty when the calm lane is empty. A weekly "nothing to report" comment
    // is the notification equivalent of an empty box, which CLAUDE.md says
    // should not render at all.
    if (comment !== '') {
      await github(`/repos/${repo}/issues/${issue.number}/comments`, {
        method: 'POST',
        body: JSON.stringify({ body: comment }),
      });
      console.log(`digest posted on #${issue.number}`);
    }
    break;
  }

  case 'close':
    await github(`/repos/${repo}/issues/${issue.number}`, {
      method: 'PATCH',
      body: JSON.stringify({ state: 'closed', state_reason: 'completed', body }),
    });
    console.log(`closed #${issue.number}`);
    break;
}
