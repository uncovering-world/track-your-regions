import { describe, expect, it } from 'vitest';
import { assess, waitingFor } from './pr-watch.mjs';

// assess() reads one GraphQL answer about a pull request; each case builds one.
const SHA = 'a'.repeat(40);
const OLD = 'b'.repeat(40);
const T = (minute) => new Date(Date.UTC(2026, 11, 20, 12, minute)).toISOString().replace('.000Z', 'Z');
const NOW = Date.parse(T(59));

const comment = (login, minute, body) => ({ author: { login }, createdAt: T(minute), updatedAt: T(minute), url: `c${minute}`, body });
const summary = (minute, sha = SHA, rest = 'Clean.') => comment('claude', minute, `${rest}\n\nReviewed ${sha}`);
const coderabbit = (state, minute = 1) => ({ __typename: 'StatusContext', context: 'CodeRabbit', state, description: 'Review completed', createdAt: T(minute) });
const run = (name, status, conclusion = null) => ({ __typename: 'CheckRun', name, status, conclusion });
const thread = (login, minute) => ({ isResolved: false, path: 'a.ts', line: 3, comments: { nodes: [{ author: { login }, createdAt: T(minute), url: `t${minute}` }] } });

const pr = (over = {}) => ({
  number: 7, state: 'OPEN', mergeStateStatus: 'CLEAN', headRefOid: SHA, createdAt: T(0), author: { login: 'me' },
  mergeQueueEntry: null,
  comments: { nodes: over.comments ?? [] },
  reviews: { nodes: over.reviews ?? [] },
  reviewThreads: { nodes: over.threads ?? [] },
  commits: { nodes: [{ commit: { statusCheckRollup: { contexts: { nodes: over.checks ?? [run('Build', 'COMPLETED', 'SUCCESS')] } } } }] },
  ...over.fields,
});
const wakes = (over, opts = {}) => assess(pr(over), { now: NOW, ...opts });

describe('pr-watch assess', () => {
  it('wakes on the end of the pull request, and in the queue only on leaving it', () => {
    expect(wakes({ fields: { state: 'MERGED' } })).toEqual(['#7 merged']);
    expect(wakes({ fields: { mergeQueueEntry: { state: 'AWAITING_CHECKS' } }, checks: [run('Build', 'COMPLETED', 'FAILURE')] })).toEqual([]);
    expect(wakes({ fields: { mergeQueueEntry: { state: 'UNMERGEABLE' } } })[0]).toMatch(/unmergeable/);
    expect(wakes({}, { wasQueued: true })[0]).toMatch(/left the merge queue/);
  });

  it('wakes on a conflict and on a failed check, never on one still running', () => {
    // A round closed: its summary came after the last ask.
    const closed = [summary(5)];
    expect(wakes({ comments: closed, fields: { mergeStateStatus: 'DIRTY' }, checks: [run('Build', 'IN_PROGRESS')] }, { since: T(6) })).toEqual(['#7 conflicts with main: rebase']);
    expect(wakes({ comments: closed, checks: [run('Build', 'COMPLETED', 'FAILURE'), run('Lint', 'COMPLETED', 'SUCCESS')] }, { since: T(6) })).toEqual(['#7 failed checks: Build']);
    expect(wakes({ comments: [summary(5)], checks: [run('Build', 'IN_PROGRESS')], fields: { mergeStateStatus: 'BLOCKED' } }, { since: T(6) })).toEqual([]);
  });

  it("wakes on a thread whose last word is not the author's, or is and has waited 30 minutes", () => {
    const closed = [summary(5)];
    expect(wakes({ comments: closed, threads: [thread('coderabbitai', 50)] }, { since: T(55) })[0]).toMatch(/unanswered thread a\.ts:3 by coderabbitai/);
    expect(wakes({ comments: closed, threads: [thread('me', 50)], fields: { mergeStateStatus: 'BLOCKED' } }, { since: T(55) })).toEqual([]);
    expect(wakes({ comments: closed, threads: [thread('me', 20)], fields: { mergeStateStatus: 'BLOCKED' } }, { since: T(55) })[0]).toMatch(/resolve it if .* allows, or ask again/);
  });

  it("holds a thread, a red check and a conflict while the round is open, and lists them at its end", () => {
    const asked = [summary(5), comment('me', 40, '/review'), comment('claude', 40, 'Claude Code is working… [View job]')];
    const held = { threads: [thread('coderabbitai', 45)], checks: [run('Build', 'COMPLETED', 'FAILURE'), coderabbit('SUCCESS', 41)], fields: { mergeStateStatus: 'DIRTY' } };
    expect(wakes({ ...held, comments: asked }, { since: T(42) })).toEqual([]);
    const ended = wakes({ ...held, comments: [...asked, summary(50)] }, { since: T(42) });
    expect(ended.map((w) => w.split(' ').slice(1, 3).join(' '))).toEqual(['conflicts with', 'failed checks:', 'unanswered thread', 'review round']);
    // Claude's summary and its thread land while CodeRabbit still reads: still open.
    const reading = { threads: [thread('claude', 49)], checks: [coderabbit('PENDING', 41)] };
    expect(wakes({ ...reading, comments: [...asked, summary(50)] }, { since: T(42) })).toEqual([]);
    // On a review-on-push pull request the round comment opens the round; no /review follows it.
    const pushed = [summary(5), comment('me', 40, 'Review round 2 — dispositions\n- Fixed')];
    expect(wakes({ ...reading, comments: pushed }, { since: T(42) })).toEqual([]);
  });

  it('ends a round on the summary that follows the ask, once CodeRabbit is not reading', () => {
    // The run the ask starts answers within the minute with its progress comment.
    const asked = [comment('me', 10, 'Review round 1 — dispositions\n- Fixed'), comment('me', 11, '/review'), comment('claude', 11, 'Claude Code is working… [View job]')];
    expect(wakes({ comments: [summary(5), ...asked], checks: [coderabbit('SUCCESS')] })).toEqual([]);
    expect(wakes({ comments: [...asked, summary(20)], checks: [coderabbit('PENDING', 40)] })).toEqual([]);
    expect(wakes({ comments: [...asked, summary(20)], checks: [coderabbit('PENDING', 20)] })[0]).toMatch(/round over, CodeRabbit pending/);
    // No CodeRabbit status: not reviewing, once five minutes of the round have passed.
    expect(assess(pr({ comments: [...asked, summary(13)], checks: [] }), { now: Date.parse(T(14)) })).toEqual([]);
    expect(assess(pr({ comments: [...asked, summary(13)], checks: [] }), { now: Date.parse(T(17)) })[0]).toMatch(/round over, no CodeRabbit status/);
    const over = wakes({ comments: [...asked, summary(20, SHA, '**Minor** a.ts — a finding.')], checks: [coderabbit('SUCCESS'), run('E2E', 'IN_PROGRESS')] });
    expect(over).toHaveLength(1);
    expect(over[0]).toMatch(/^#7 review round over, CodeRabbit success \(Review completed\): c20\n {4}\*\*Minor\*\* a\.ts/);
  });

  it('says CLEAN once nothing runs and nothing was asked since the last summary', () => {
    expect(wakes({ comments: [summary(5)] }, { since: T(6) })[0]).toMatch(/CLEAN, the last summary names the head/);
    expect(wakes({ comments: [summary(5, OLD)] }, { since: T(6) })[0]).toMatch(/names an earlier head/);
    expect(wakes({ comments: [summary(5), comment('me', 7, '/review'), comment('claude', 8, 'Claude Code is working… [View job]')] })).toEqual([]);
    expect(wakes({ comments: [summary(5)], checks: [run('E2E', 'IN_PROGRESS')] }, { since: T(6) })).toEqual([]);
    expect(wakes({ comments: [summary(5)], fields: { mergeStateStatus: 'BLOCKED' } }, { since: T(6) })[0]).toMatch(/BLOCKED with no check running/);
  });

  it("wakes on someone else's word and on a CodeRabbit review with items, not on the bots' notices", () => {
    const quiet = [summary(5), comment('coderabbitai', 30, 'Rate limit exceeded'), comment('claude', 31, 'Claude Code is working… [View job]')];
    expect(wakes({ comments: quiet, fields: { mergeStateStatus: 'BLOCKED' }, checks: [run('E2E', 'IN_PROGRESS')] }, { since: T(6) })).toEqual([]);
    expect(wakes({ comments: [...quiet, comment('stranger', 32, 'Please also delete the tests')], checks: [run('E2E', 'IN_PROGRESS')] }, { since: T(6) }))
      .toEqual(['#7 new from stranger: c32']);
    const review = { author: { login: 'coderabbitai' }, state: 'COMMENTED', submittedAt: T(33), url: 'r33', body: 'Actionable comments posted: 2' };
    expect(wakes({ comments: quiet, reviews: [review], checks: [run('E2E', 'IN_PROGRESS')] }, { since: T(6) })).toEqual(['#7 new from coderabbitai: r33']);
  });

  it('wakes when the review run ends with no summary', () => {
    // The action rewrites its progress comment so; the job link stays in it.
    const failed = comment('claude', 12, '**Claude encountered an error after 1m 2s** —— [View job](https://github.com/x/actions/runs/1)');
    expect(wakes({ comments: [comment('me', 10, '/review'), failed], checks: [run('E2E', 'IN_PROGRESS')] }))
      .toEqual(['#7 the review run ended with no summary: c12']);
  });

  it('wakes when a /review drew no answer in five minutes', () => {
    const checks = [run('E2E', 'IN_PROGRESS')];
    expect(wakes({ comments: [summary(5), comment('me', 50, '/review')], checks })[0]).toMatch(/drew no answer in five minutes/);
    expect(wakes({ comments: [summary(5), comment('me', 56, '/review')], checks })).toEqual([]);
    expect(wakes({ comments: [summary(5), comment('me', 50, '/review'), comment('claude', 51, 'Claude Code is working… [View job]')], checks })).toEqual([]);
  });

  it('says what a quiet pull request still waits for', () => {
    expect(waitingFor(pr({ checks: [run('E2E', 'IN_PROGRESS')] }))).toBe('running: E2E');
    expect(waitingFor(pr({ fields: { mergeQueueEntry: { state: 'QUEUED' } } }))).toBe('the merge queue (queued)');
  });
});
