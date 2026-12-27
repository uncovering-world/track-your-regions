import { describe, expect, it } from 'vitest';
import {
  agree, cardsOf, closingComment, driftOf, faultOf, fullSweepLine, goesOn, holderOf, leadsOf, leftOfFull, mayNotClose, ownedDebts, pathsIn, plain, report, sampleOf, similar, staleBecause, wantsSecond,
} from './issues-sweep.mjs';

const issue = (number, over = {}) => ({
  number, title: `Issue ${number}`, body: '', state: 'OPEN', createdAt: '2026-10-01T00:00:00Z', updatedAt: '2026-10-02T00:00:00Z',
  type: 'Task', labels: [], children: [], blockers: [], fields: {}, status: '📋 Backlog', pulls: [], ...over,
});
const nobody = { queues: [], openPulls: [], branches: [] };
const open = new Map([1, 2, 3].map((n) => [n, issue(n)]));

describe('issues-sweep: what is left alone', () => {
  it('names who holds an issue, and by what', () => {
    expect(holderOf(issue(5), nobody)).toBeNull();
    expect(holderOf(issue(5, { labels: ['queue'] }), nobody)).toBe('is a queue');
    expect(holderOf(issue(5, { labels: ['maintainer-check'] }), nobody)).toBe('labelled maintainer-check');
    expect(holderOf(issue(5, { parent: { number: 4, labels: { nodes: [{ name: 'maintainer-check' }] } } }), nobody)).toBe('its epic #4 is labelled maintainer-check');
    expect(holderOf(issue(5), { ...nobody, queues: [{ number: 9, body: '- [ ] #5 — why — **next**' }] })).toBe('queue #9, next');
    expect(holderOf(issue(5, { status: '⏳ Waiting' }), nobody)).toBe('board: Waiting');
    expect(holderOf(issue(5), { ...nobody, openPulls: [{ number: 8, title: 'x', body: 'Part of #5.' }] })).toBe('open pull request #8');
    expect(holderOf(issue(5), { ...nobody, branches: ['feature/5-slug'] })).toBe('branch feature/5-slug');
  });

  it('does not take #55 for #5', () => {
    expect(holderOf(issue(5), { queues: [], openPulls: [{ number: 8, title: 'x', body: 'Closes #55' }], branches: ['feature/55-slug', 'fix/15-slug'] })).toBeNull();
  });
});

describe('issues-sweep: leads', () => {
  const tree = { files: new Set(['backend/src/a.ts']), adrs: { 'ADR-0001': 'Accepted', 'ADR-0002': 'Superseded by ADR-0003' } };

  it('counts a pull request once and remembers that one of its links closes', () => {
    const link = (willCloseTarget) => ({ willCloseTarget, source: { __typename: 'PullRequest', number: 7, title: 't', state: 'MERGED', mergedAt: '2026-11-01T00:00:00Z' } });
    expect(plain({ number: 1, body: '', timelineItems: { nodes: [link(true), link(false), { source: { __typename: 'Issue' } }] } }).pulls)
      .toEqual([{ number: 7, title: 't', state: 'MERGED', mergedAt: '2026-11-01T00:00:00Z', closes: true }]);
  });

  it('finds what the data gives away', () => {
    const { leads } = leadsOf(issue(1, {
      body: '`backend/src/a.ts`, `backend/src/gone.ts`, docs/local/plans/1-x.md, ADR-0001 and ADR-0002',
      children: [{ number: 2, state: 'CLOSED' }], pulls: [{ number: 7, title: 'Seven', mergedAt: '2026-11-01T00:00:00Z', closes: false }],
    }), tree);
    expect(leads).toEqual(['all 1 sub-issues are closed', 'merged and names it: #7 Seven', 'names files that are gone: backend/src/gone.ts',
      'names a superseded ADR', 'ADRs with a changed status: ADR-0002: Superseded by ADR-0003']);
  });

  it('passes over a pull request merged before the issue was written, and an issue with nothing to show', () => {
    expect(leadsOf(issue(1, { pulls: [{ number: 7, title: 'Seven', mergedAt: '2026-01-01T00:00:00Z' }] }), tree)).toEqual({ leads: [], strength: 0 });
  });

  it('puts the title with the same rare words first', () => {
    const others = [issue(1, { title: 'The map shows a region' }), issue(2, { title: "A refused museum keeps the badge" }), issue(3, { title: 'The map shows a badge' }), issue(4, { title: 'The map moves' })];
    expect(similar({ number: 9, title: 'Refused museums keep their badge' }, others).map((s) => s.number)).toEqual([2, 3]);
    expect(similar(others[0], others).map((s) => s.number)).not.toContain(1);
  });

  it('reads file names without the line and once', () => {
    expect(pathsIn(['see frontend/src/x.tsx', '4 and frontend/src/x.tsx.'].join(':'))).toEqual(['frontend/src/x.tsx']);
  });
});

describe('issues-sweep: what is due', () => {
  const verdict = { number: 1, verdict: 'valid', at: '2026-12-01T00:00:00Z', updatedAt: '2026-10-02T00:00:00Z' };

  it('judges again what changed itself, by a merge or in a file it names', () => {
    expect(staleBecause(issue(1), verdict, new Set())).toBeNull();
    expect(staleBecause(issue(1, { updatedAt: '2026-12-02T00:00:00Z' }), verdict, new Set())).toBe('the issue changed');
    expect(staleBecause(issue(1, { pulls: [{ number: 7, mergedAt: '2026-12-02T00:00:00Z' }, { number: 8, mergedAt: null }] }), verdict, new Set())).toBe('#7 merged');
    expect(staleBecause(issue(1, { body: 'db/init/01-schema.sql' }), verdict, new Set(['db/init/01-schema.sql']))).toBe('db/init/01-schema.sql changed');
    const both = 'docs/tech/experiences.md and docs/decisions/0001-a.md';
    expect(staleBecause(issue(1, { body: both }), verdict, new Set(['docs/tech/experiences.md']))).toBeNull();
    expect(staleBecause(issue(1, { body: both }), verdict, new Set(['docs/decisions/0001-a.md']))).toBe('docs/decisions/0001-a.md changed');
  });

  it('draws the same sample for the same seed, over every area', () => {
    const many = Array.from({ length: 40 }, (_, n) => issue(n + 1, { fields: { Theme: n < 37 ? 'Experiences' : `Area ${n}` } }));
    const drawn = sampleOf(many, 8, 3);
    expect(drawn).toEqual(sampleOf(many, 8, 3));
    expect(new Set(drawn.map((i) => i.fields.Theme)).size).toBe(4);
    expect(new Set(drawn.map((i) => i.number)).size).toBe(8);
    expect(sampleOf(many, 99, 3)).toHaveLength(40);
  });
});

describe('issues-sweep: a verdict', () => {
  it('is refused without its proof', () => {
    expect(faultOf({ number: 9, verdict: 'valid', why: 'x' }, open)).toMatch('not an open issue');
    expect(faultOf({ number: 1, verdict: 'stale', why: 'x' }, open)).toMatch('verdict must be');
    expect(faultOf({ number: 1, verdict: 'valid', why: ' ' }, open)).toMatch('no reason');
    expect(faultOf({ number: 1, verdict: 'done', why: 'x' }, open)).toMatch('pull requests');
    expect(faultOf({ number: 1, verdict: 'duplicate', why: 'x', of: 1 }, open)).toMatch('another open issue');
    expect(faultOf({ number: 1, verdict: 'outdated-text', why: 'x' }, open)).toMatch('left');
    expect(faultOf({ number: 1, verdict: 'duplicate', why: 'x', of: 2 }, open)).toBeNull();
  });

  it('is shared by two readers only when they name the same issue', () => {
    expect(agree({ verdict: 'duplicate', of: 2 }, { verdict: 'duplicate', of: 3 })).toBe(false);
    expect(agree({ verdict: 'done' }, { verdict: 'done' })).toBe(true);
    expect(agree({ verdict: 'done' }, undefined)).toBe(false);
  });
});

describe('issues-sweep: closing', () => {
  const done = { number: 1, verdict: 'done', pulls: [7], why: 'It is there.', updatedAt: '2026-10-02T00:00:00Z', second: { verdict: 'done' } };
  const copy = { number: 1, verdict: 'duplicate', of: 2, why: 'Same.', updatedAt: '2026-10-02T00:00:00Z', ofUpdatedAt: '2026-10-02T00:00:00Z', second: { verdict: 'duplicate', of: 2 } };
  const facts = { holder: null, merged: new Set([7]), openIssues: open, ledger: {} };

  it('lets a proved one through', () => {
    expect(mayNotClose(done, issue(1), facts)).toBeNull();
    expect(mayNotClose(copy, issue(1), facts)).toBeNull();
  });

  it.each([
    ['no verdict', undefined, issue(1), facts, 'has no verdict'],
    ['an obsolete one', { ...done, verdict: 'obsolete' }, issue(1), facts, 'only done and duplicate'],
    ['one reading', { ...done, second: undefined }, issue(1), facts, 'nobody has read it a second time'],
    ['two answers', { ...done, second: { verdict: 'valid' } }, issue(1), facts, 'the second reader says valid'],
    ['a closed one', done, issue(1, { state: 'CLOSED' }), facts, 'closed already'],
    ['a change since', done, issue(1, { updatedAt: '2026-12-02T00:00:00Z' }), facts, 'changed since'],
    ['a holder', done, issue(1), { ...facts, holder: 'queue #9, next' }, 'is held'],
    ['one that a person reopened', done, issue(1, { reopened: true }), facts, 'reopened'],
    ['an open slice', done, issue(1, { children: [{ state: 'OPEN' }] }), facts, 'open sub-issues'],
    ['a pull request never merged', done, issue(1), { ...facts, merged: new Set() }, 'not merged: 7'],
    ['a closed original', copy, issue(1), { ...facts, openIssues: new Map() }, '#2 is not open'],
    ['an original changed since', copy, issue(1), { ...facts, openIssues: new Map([[2, issue(2, { updatedAt: '2026-12-02T00:00:00Z' })]]) }, '#2 changed since'],
    ['one a file names as owner', done, issue(1), { ...facts, debts: ['a.yaml'] }, 'owner of a debt in a.yaml'],
    ['a loop of duplicates', copy, issue(1), { ...facts, ledger: { 2: { verdict: 'duplicate', of: 1 } } }, 'itself judged duplicate'],
  ])('refuses %s', (_, verdict, now, about, said) => {
    expect(mayNotClose(verdict, now, about)).toMatch(said);
  });

  it('finds the files that name an issue as the owner, and no mention beside it', () => {
    const lines = ["a.mjs:  'x.ts': { breaches: 4, slice: '#5' },", 'b.yaml:      issue: "#4, #5"', 'c.yaml:      issue: "#55"', 'd.ts:// the rule of #5', 'e.yaml:  issues: [3349, 5]', 'f.yaml:  issues: [55]', 'g.json:  "issue": 5,'];
    expect(ownedDebts(lines, 5)).toEqual(['a.mjs', 'b.yaml', 'e.yaml', 'g.json']);
  });

  it('says the proof first', () => {
    expect(closingComment(done)).toMatch(/^Done in #7\. It is there\./);
    expect(closingComment(copy)).toMatch(/^Duplicate of #2, which stays open\./);
  });
});

describe('issues-sweep: the board', () => {
  const card = (status, over) => issue(5, { status, ...over });

  it('knows the Status of a closed card and of one with none', () => {
    expect(driftOf(card('⏳ Waiting', { state: 'CLOSED' }), nobody)).toMatchObject({ set: 'Done' });
    expect(driftOf(card(null), nobody)).toMatchObject({ set: 'Backlog' });
    expect(driftOf(card('✅ Done', { state: 'CLOSED' }), nobody)).toBeNull();
    expect(driftOf(card('📋 Backlog'), nobody)).toBeNull();
  });

  it('takes only the cards of this repository', () => {
    const item = (name, number) => ({ content: { number, title: 't', state: 'CLOSED', repository: { nameWithOwner: name } }, fieldValueByName: { name: '⏳ Waiting' } });
    expect(cardsOf([item('uncovering-world/track-your-regions', 5), item('uncovering-world/other', 6), { content: {} }, { content: null }]))
      .toEqual([{ number: 5, title: 't', state: 'CLOSED', status: '⏳ Waiting', type: null, labels: [] }]);
  });

  it('leaves to its holder a started one that nothing shows to be started', () => {
    const pull = { ...nobody, openPulls: [{ title: '', body: 'Part of #5' }] };
    expect(driftOf(card('👀 In review'), nobody)).toEqual({ why: 'In review, and no open pull request names it' });
    expect(driftOf(card('👀 In review'), pull)).toBeNull();
    expect(driftOf(card('🏗 In progress'), nobody).set).toBeUndefined();
    expect(driftOf(card('🏗 In progress'), { ...nobody, branches: ['fix/5-x'] })).toBeNull();
    expect(driftOf(card('🏗 In progress'), { ...nobody, queues: [{ number: 9, body: '- [ ] #5 — why — **in progress**' }] })).toBeNull();
    expect(driftOf(card('🏗 In progress', { type: 'Epic' }), nobody)).toBeNull();
    expect(driftOf(card('✅ Done'), nobody).set).toBeUndefined();
  });
});

it('reports the counts, where two readers differ and the odd priorities', () => {
  const text = report({ 1: { number: 1, verdict: 'done', why: 'Built.', second: { verdict: 'valid', why: 'Half.' } }, 2: { number: 2, verdict: 'valid', why: 'x', priority: 'High, yet nobody sees it' }, 9: { number: 9, verdict: 'done', why: 'closed since' } }, open);
  expect(text).toMatch('2 of 3 open issues judged: done 1, duplicate 0');
  expect(text).toMatch('#1: done / valid: Half.');
  expect(text).toMatch('#2 High, yet nobody sees it');
});

describe('issues-sweep: the full sweep after a milestone', () => {
  const closed = [{ title: 'Old', closed_at: '2026-09-28T22:00:00Z' }, { title: 'Model', closed_at: '2026-12-27T00:34:37Z' }];
  const full = { startedAt: '2026-12-27T12:00:00.000Z', issues: [1, 2, 3] };
  const at = (number, when) => ({ [number]: { number, verdict: 'valid', at: when } });

  it('is owed from the last milestone closed until one has begun', () => {
    expect(fullSweepLine(closed, undefined)).toMatch('ASKS: the milestone "Model" closed on 2026-12-27');
    expect(fullSweepLine(closed, { ...full, startedAt: '2026-12-26T12:00:00.000Z' })).toMatch('ASKS: the milestone "Model"');
    expect(fullSweepLine([], undefined)).not.toMatch('ASKS');
  });

  it('asks until every issue free at its start and still open and free is read again', () => {
    const snapshot = { open: [issue(1), issue(2), issue(3, { holder: 'queue #9, next' }), issue(4)] };
    const ledger = { ...at(1, '2026-12-27T12:00:00.000Z'), ...at(2, '2026-12-20T12:00:00.000Z') };
    expect(fullSweepLine(closed, full, snapshot, ledger)).toBe('ASKS: the full sweep begun on 2026-12-27 has 1 issues left to read, a first or a second time: /issues-sweep full goes on with it');
    expect(fullSweepLine(closed, full, snapshot, { ...ledger, ...at(2, '2026-12-28T12:00:00.000Z') })).toBe('the last full sweep began on 2026-12-27 and is read to its end');
  });

  it('is not at its end while a verdict that would end an issue waits for its second reader', () => {
    const first = { number: 1, verdict: 'obsolete', why: 'x', at: '2026-12-27T13:00:00.000Z' };
    const snapshot = { open: [issue(1)] };
    expect(fullSweepLine(closed, full, snapshot, { 1: first })).toMatch('has 1 issues left to read');
    expect(goesOn(closed, full, snapshot, { 1: first })).toBe(true);
    expect(report({ 1: first }, open)).toMatch('to be read a second time: #1');
    expect(fullSweepLine(closed, full, snapshot, { 1: { ...first, second: { verdict: 'valid' } } })).toMatch('read to its end');
    expect(wantsSecond({ verdict: 'valid' })).toBe(false);
  });

  it('is gone on with while unfinished, and begun anew once finished or once another milestone closes', () => {
    const snapshot = { open: [issue(1), issue(2)] };
    const half = at(1, '2026-12-27T13:00:00.000Z');
    expect(goesOn(closed, full, snapshot, half)).toBe(true);
    expect(goesOn(closed, full, snapshot, { ...half, ...at(2, '2026-12-27T13:00:00.000Z') })).toBe(false);
    expect(goesOn([...closed, { title: 'Next', closed_at: '2027-01-20T00:00:00Z' }], full, snapshot, half)).toBe(false);
    expect(goesOn([], undefined, snapshot, {})).toBe(false);
  });

  it('reads an issue again only when the sweep took it in', () => {
    expect(leftOfFull(issue(2), at(2, '2026-12-20T12:00:00.000Z')[2], full)).toBe(true);
    expect(leftOfFull(issue(4), undefined, full)).toBe(false);
    expect(leftOfFull(issue(2), undefined, undefined)).toBe(false);
  });
});
