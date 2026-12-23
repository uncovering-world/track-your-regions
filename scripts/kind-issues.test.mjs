import { describe, expect, it } from 'vitest';

import { kindIssueFindings, wantedOrder } from './kind-issues.mjs';

const kind = (slug, issue, status = 'proposed') => ({ slug, status, issue });
const KINDS = [kind('towers', 1808, 'live'), kind('regional-food', 1677), kind('parks-and-gardens', 2317), kind('coins', null)];
const RANKING = ['regional-food', 'parks-and-gardens'];
const STATES = new Map([[1808, 'CLOSED'], [1677, 'OPEN'], [2317, 'OPEN']]);

describe('the kinds and their issues', () => {
  it('agree where each ranked kind has an open issue under the epic, in the ranking\'s order', () => {
    // Towers is live and keeps the closed issue that built it; coins are left off and need none.
    expect(kindIssueFindings(KINDS, RANKING, STATES, [1677, 2317])).toEqual([]);
  });

  it('names a closed issue, a missing one, a ranked kind with none, and one outside the epic', () => {
    const kinds = [kind('regional-food', 1677), kind('parks-and-gardens', 99999), kind('markets', null), kind('lighthouses', 1811)];
    const states = new Map([[1677, 'CLOSED'], [1811, 'OPEN']]);
    expect(kindIssueFindings(kinds, ['regional-food', 'parks-and-gardens', 'markets', 'lighthouses'], states, [])).toEqual([
      'regional-food is only proposed and names #1677, which is closed',
      'parks-and-gardens names #99999, which does not exist',
      'markets is in the ranking and has no issue',
      'lighthouses\'s #1811 is not under #599',
    ]);
  });

  it('names a kind that waits for what is closed or was never there: it can be built, or waits for something else', () => {
    const waiting = KINDS.map(one => (one.slug === 'regional-food' ? { ...one, waits_for: 1676 } : one));
    expect(kindIssueFindings(waiting, RANKING, new Map([...STATES, [1676, 'OPEN']]), [1677, 2317])).toEqual([]);
    expect(kindIssueFindings(waiting, RANKING, new Map([...STATES, [1676, 'CLOSED']]), [1677, 2317])).toEqual([
      'regional-food waits for #1676, which is closed: name what it waits for now, or nothing',
    ]);
    expect(kindIssueFindings(waiting, RANKING, STATES, [1677, 2317])).toEqual([expect.stringContaining('#1676, which does not exist')]);
  });

  it('names an issue of the epic no kind points at, and an order that is not the ranking\'s', () => {
    expect(kindIssueFindings(KINDS, RANKING, STATES, [2317, 1678, 1677])).toEqual([
      '#1678 is under #599 and no kind of the ranking names it',
      'the issues under #599 are not in the ranking\'s order: node scripts/kind-issues.mjs order',
    ]);
  });

  it('names the issue of a live kind, or of one the ranking leaves off, which has no place in the epic', () => {
    const [first] = RANKING;
    const ranked = RANKING.filter(slug => slug !== first);
    const left = KINDS.find(({ slug }) => slug === first).issue;
    const others = ranked.map(slug => KINDS.find(one => one.slug === slug).issue);
    expect(kindIssueFindings(KINDS, ranked, STATES, [...others, left])).toEqual([`#${left} is under #599 and no kind of the ranking names it`]);
  });

  it('puts the ranked kinds first and leaves the rest as they stand; two kinds of one issue are one place', () => {
    const kinds = [...KINDS, kind('regional-drinks', 1677)];
    expect(wantedOrder(kinds, ['regional-drinks', ...RANKING], [882, 2317, 1812, 1677])).toEqual([1677, 2317, 882, 1812]);
  });
});
