import { describe, expect, it } from 'vitest';
import type { AdmissionFigures } from '../../../api/admissionFigures';
import { hasTests, nearbyHeading, overTheWorldLine, stripPosition, stripTop, testFigure, worldClaim } from './ruleTestWords';

type Nearby = NonNullable<AdmissionFigures['nearby']>;

const nearby = (over: Partial<Nearby>): Nearby => ({
  read: 'read', radiusKm: 150, best: 10, neighbours: 412, tooFew: null, along: false, minimums: [], tests: [], ...over,
});

describe('a test on its strip', () => {
  it('stands a figure on a log scale from 0 to the kind\'s best, so a square and the Champs-Élysées both fit', () => {
    // Cathedral Square's 24,820 readers against the Champs-Élysées' 758,432: three quarters along, not a thirtieth.
    expect(stripPosition(24_820, 758_432)).toBeCloseTo(0.747, 3);
    expect(stripPosition(0, 758_432)).toBe(0);
    expect(stripPosition(758_432, 758_432)).toBe(1);
    // A figure past the best stands at the end; a strip with nothing to measure keeps everything at 0.
    expect(stripPosition(200, 159)).toBe(1);
    expect(stripPosition(5, 0)).toBe(0);
  });

  it('ends at the best, or further where a line or the place is over it', () => {
    expect(stripTop(159, 24, 34)).toBe(159);
    expect(stripTop(null, 24, 34)).toBe(34);
    expect(stripTop(4, 0, null)).toBe(4);
  });

  it('writes whole figures through the locale and a share of a median to two places', () => {
    expect(testFigure(147_700)).toBe('147,700');
    expect(testFigure(1.25)).toBe('1.25');
    expect(testFigure(0.61725)).toBe('0.62');
  });
});

describe("the surroundings group's heading", () => {
  it('says what the place was compared against, or why it was not', () => {
    expect(nearbyHeading(nearby({}))).toBe('Fame nearby, against the 10 best places within 150 km');
    expect(nearbyHeading(nearby({ read: 'notNeeded' }))).toBe('Fame nearby: not needed for this decision');
    expect(nearbyHeading(nearby({ read: 'unread' }))).toBe('Fame nearby: not read for this place');
    expect(nearbyHeading(nearby({ neighbours: 3, tooFew: 5 })))
      .toBe('Fame nearby: 3 places within 150 km, fewer than the 5 it compares against');
    expect(nearbyHeading(nearby({
      minimums: [{ signal: 'editions', value: 1, line: 3, result: 'failed' }],
    }))).toBe('Fame nearby: not compared, it is under the least every place needs');
  });
});

describe('why the world\'s tests let a place in (#2184)', () => {
  const world = (passed: boolean[], named: boolean): AdmissionFigures => ({
    decision: { admitted: passed.some(Boolean) || named, tier: 'world', reason: null },
    world: {
      tests: passed.map((p, i) => ({ signal: i === 0 ? 'editions' : 'readers', value: 1, line: 1, passed: p, best: null })),
      named: { guide: named, guides: null, atlas: null, atlasUrl: null, heritage: null, readersLine: 1, passed: named },
      year: null,
    },
    nearby: null,
    languages: [],
  });

  it('names the first test it passed, its languages before its readers and its mark after both, with no figure', () => {
    // The Sanctuary of Asklepios in Places of worship: 12 languages under the line of 16, 52,853 readers over 46,815.
    expect(worldClaim(world([false, true], true))).toBe('Known worldwide: enough people read about it.');
    expect(worldClaim(world([true, true], true))).toBe('Known worldwide: written about in enough Wikipedia languages.');
    expect(worldClaim(world([false, false], true))).toBe('Known worldwide: a travel guide or a list names it.');
  });

  it('says nothing where it passed no test, or no run read them', () => {
    expect(worldClaim(world([false, false], false))).toBeNull();
    expect(worldClaim({ decision: { admitted: false, tier: null, reason: null }, world: null, nearby: null, languages: [] })).toBeNull();
  });

  it('passes by either number test or by a mark with the readers it opens, never with no world read', () => {
    expect(overTheWorldLine(world([true, false], false))).toBe(true);
    expect(overTheWorldLine(world([false, false], true))).toBe(true);
    expect(overTheWorldLine(world([false, false], false))).toBe(false);
    expect(overTheWorldLine({ decision: { admitted: false, tier: null, reason: null }, world: null, nearby: null, languages: [] })).toBe(false);
  });
});

describe('whether the figures hold a test to show', () => {
  it('shows the world\'s tests, or the surroundings\' as read, and never a row that only says nothing was read', () => {
    expect(hasTests(undefined)).toBe(false);
    const decision: AdmissionFigures['decision'] = { admitted: false, tier: null, reason: null };
    expect(hasTests({ decision, world: null, nearby: null, languages: [] })).toBe(false);
    expect(hasTests({ decision, world: null, nearby: nearby({ read: 'unread' }), languages: [] })).toBe(false);
    expect(hasTests({ decision, world: null, nearby: nearby({}), languages: [] })).toBe(true);
  });
});
