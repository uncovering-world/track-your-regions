import { describe, expect, it } from 'vitest';
import type { PlaceDate } from '@tyr/shared/lifetime';
import { linkTimesOf, linkViewsOf, statementTimeOf } from './linkPeriods.js';
import type { RawStatement } from './queries.js';

// The subset's facts of 2026-12-01 (#2622): the Gardner Q49135, The Concert
// Q1169395, The Storm on the Sea of Galilee Q2246489. Statement ids keep the
// item's prefix and a made-up tail of the shape Wikidata gives one.
const GARDNER = 'Q49135';
const NOW = new Date('2026-12-01T12:00:00Z');
const year = (y: number): PlaceDate => ({ year: y, month: null, day: null, span: null, circa: false });
const day = (y: number, m: number, d: number): PlaceDate => ({ year: y, month: m, day: d, span: null, circa: false });
const THEFT = day(1990, 3, 18);

function statement(
  work: string, venue: string | null, property: 'P195' | 'P276', id: string,
  { from = null, until = null, ended = false, rank = 'normal', causes = [] }: {
    from?: PlaceDate | null; until?: PlaceDate | null; ended?: boolean; rank?: 'normal' | 'preferred'; causes?: string[];
  } = {},
): RawStatement {
  return { work, venue, property, rank, ended, held: { statement: `${work}$${id}`, from, until, causes } };
}

const CONCERT = [
  statement('Q1169395', GARDNER, 'P195', '0a1b2c3d-0001', { from: year(1892) }),
  statement('Q1169395', null, 'P195', '0a1b2c3d-0002', { from: THEFT, rank: 'preferred' }),
  statement('Q1169395', GARDNER, 'P276', '0a1b2c3d-0003', { from: year(1892), until: THEFT, ended: true }),
  statement('Q1169395', null, 'P276', '0a1b2c3d-0004', { from: THEFT, rank: 'preferred' }),
];
const STORM = [
  statement('Q2246489', GARDNER, 'P195', '0a1b2c3d-0011'),
  statement('Q2246489', null, 'P195', '0a1b2c3d-0012', { from: THEFT, rank: 'preferred' }),
];
const same = (qid: string) => qid;

describe('linkViewsOf: when a work was at a venue it is not at today', () => {
  it('reads the Concert at the Gardner as one period, 1892 to the theft, lost, ended by its location', () => {
    const views = linkViewsOf(CONCERT, same, new Set(), NOW);
    expect(views.get(GARDNER)).toEqual([{
      from: { ...year(1892), property: 'P276', statement: 'Q1169395$0a1b2c3d-0003' },
      ended: true,
      until: { ...THEFT, property: 'P276', statement: 'Q1169395$0a1b2c3d-0003' },
      ending: 'lost',
    }]);
  });

  it('reads the Storm as gone on the day its collection turned unknown, its start not known', () => {
    expect(linkViewsOf(STORM, same, new Set(), NOW).get(GARDNER)).toEqual([{
      from: null,
      ended: true,
      until: { ...THEFT, property: 'P195', statement: 'Q2246489$0a1b2c3d-0012' },
      ending: 'lost',
    }]);
  });

  it('gives one view whatever order a door answered in', () => {
    const reversed = [...CONCERT].reverse();
    expect(linkViewsOf(reversed, same, new Set(), NOW)).toEqual(linkViewsOf(CONCERT, same, new Set(), NOW));
  });

  it('reads how it left off the end cause first: a theft is stolen', () => {
    const stolen = [statement('Q1', 'Q2', 'P276', 'aa-1', { from: year(1950), until: year(1990), ended: true, causes: ['Q2727213'] })];
    expect(linkViewsOf(stolen, same, new Set(), NOW).get('Q2')?.[0].ending).toBe('stolen');
  });

  it('reads a work that went to another named venue as moved: Guernica left MoMA in 1981', () => {
    const guernica = [
      statement('Q175036', 'MoMA', 'P276', 'aa-1', { from: year(1939), until: year(1981), ended: true }),
      statement('Q175036', 'Q460889', 'P276', 'aa-2', { from: year(1992) }),
    ];
    expect(linkViewsOf(guernica, same, new Set(['Q460889']), NOW)).toEqual(new Map([
      ['Q460889', [{ from: { ...year(1992), property: 'P276', statement: 'Q175036$aa-2' }, ended: false, until: null, ending: null }]],
      ['MoMA', [{
        from: { ...year(1939), property: 'P276', statement: 'Q175036$aa-1' },
        ended: true,
        until: { ...year(1981), property: 'P276', statement: 'Q175036$aa-1' },
        ending: 'moved',
      }]],
    ]));
  });

  it('gives nothing for a departure with no date: the link stays as placement left it', () => {
    const undated = [
      statement('Q1', 'Q2', 'P195', 'aa-1'),
      statement('Q1', 'Q3', 'P195', 'aa-2'),
    ];
    expect(linkViewsOf(undated, same, new Set(['Q3']), NOW).has('Q2')).toBe(false);
  });

  it('reads no departure from an end that may still lie ahead', () => {
    const ahead = [statement('Q1', 'Q2', 'P276', 'aa-1', { from: year(2020), until: year(2027), ended: true })];
    expect(linkViewsOf(ahead, same, new Set(), NOW).has('Q2')).toBe(false);
  });
});

describe('linkViewsOf: a venue the work is at today', () => {
  it('holds one open period from the earliest start, so a loan away and back leaves no departure at home', () => {
    // Lent to an exhibition in 1960 and back in 1961: home since 1900 all along (rule 3).
    const loan = [
      statement('Q1', 'HOME', 'P195', 'aa-1', { from: year(1900) }),
      statement('Q1', 'HOME', 'P276', 'aa-2', { from: year(1900), until: year(1960), ended: true }),
      statement('Q1', 'SHOW', 'P276', 'aa-3', { from: year(1960), until: year(1961), ended: true }),
      statement('Q1', 'HOME', 'P276', 'aa-4', { from: year(1961) }),
    ];
    const views = linkViewsOf(loan, same, new Set(['HOME']), NOW);
    expect(views.get('HOME')).toEqual([{ from: { ...year(1900), property: 'P195', statement: 'Q1$aa-1' }, ended: false, until: null, ending: null }]);
    expect(views.get('SHOW')?.[0]).toMatchObject({ ended: true, ending: 'moved' });
  });

  it('holds no period where no statement dates the work there', () => {
    expect(linkViewsOf([statement('Q1', 'HOME', 'P195', 'aa-1')], same, new Set(['HOME']), NOW).get('HOME')).toEqual([]);
  });

  it('keeps a stay that ended before the work came back: home 1900 to 1950, elsewhere, home again from 2000', () => {
    const back = [
      statement('Q1', 'HOME', 'P195', 'aa-1', { from: year(1900), until: year(1950), ended: true }),
      statement('Q1', 'OTHER', 'P195', 'aa-2', { from: year(1950), until: year(2000), ended: true }),
      statement('Q1', 'HOME', 'P195', 'aa-3', { from: year(2000) }),
    ];
    const home = linkViewsOf(back, same, new Set(['HOME']), NOW).get('HOME');
    expect(home).toEqual([
      {
        from: { ...year(1900), property: 'P195', statement: 'Q1$aa-1' },
        ended: true,
        until: { ...year(1950), property: 'P195', statement: 'Q1$aa-1' },
        ending: 'moved',
      },
      { from: { ...year(2000), property: 'P195', statement: 'Q1$aa-3' }, ended: false, until: null, ending: null },
    ]);
  });
});

describe('linkViewsOf: how a stay ended', () => {
  it('reads the end off what held the work on its last day, not off a loan over before it', () => {
    const stay = [
      statement('Q1', 'HOME', 'P276', 'aa-1', { from: year(1900), until: year(2000), ended: true }),
      statement('Q1', 'OTHER', 'P276', 'aa-2', { from: year(1950), until: year(1960), ended: true }),
      statement('Q1', null, 'P276', 'aa-3', { from: year(2000), rank: 'preferred' }),
    ];
    const home = linkViewsOf(stay, same, new Set(), NOW).get('HOME');
    expect(home).toEqual([expect.objectContaining({ until: expect.objectContaining({ year: 2000 }), ending: 'lost' })]);
  });
});

describe('linkViewsOf: what the writer would refuse, and ties', () => {
  it('keeps a theft\'s own end and its "stolen" over an inferred one on the same day, its start not known', () => {
    const both = [
      statement('Q1', 'V', 'P195', 'aa-1'),
      statement('Q1', null, 'P195', 'aa-2', { from: THEFT }),
      statement('Q1', 'V', 'P276', 'aa-3', { until: THEFT, ended: true, causes: ['Q2727213'] }),
    ];
    const [period] = linkViewsOf(both, same, new Set(), NOW).get('V') ?? [];
    expect(period).toMatchObject({ ending: 'stolen', until: { property: 'P276', statement: 'Q1$aa-3' } });
  });

  it('reads nothing rather than failing where a span makes two periods share a day', () => {
    const century = { year: 1900, month: null, day: null, span: 'century' as const, circa: false };
    const clash = [
      statement('Q1', 'V', 'P276', 'aa-1', { from: century, until: year(1840), ended: true }),
      statement('Q1', 'V', 'P276', 'aa-2', { from: year(1850), until: year(1860), ended: true }),
    ];
    expect(linkViewsOf(clash, same, new Set(), NOW).has('V')).toBe(false);
  });
});

describe('linkTimesOf', () => {
  const inputs = {
    statements: new Map([['Q1169395', CONCERT], ['Q2246489', STORM]]),
    venueOf: same,
    placedToday: {},
    written: {},
    admitted: new Set([GARDNER]),
  };

  it('names the Gardner as a venue both works left, and writes no time at a venue they are written at', () => {
    const times = linkTimesOf(inputs, NOW);
    expect([...times.left('Q1169395').keys()]).toEqual([GARDNER]);
    expect([...times.left('Q2246489').keys()]).toEqual([GARDNER]);
    expect(times.at('Q2246489', 'Q123')).toEqual([]);
  });

  it('never lists as gone a work the statements place at the venue today, whatever the kind kept off it', () => {
    const times = linkTimesOf({ ...inputs, placedToday: { Q1169395: [GARDNER] } }, NOW);
    expect(times.left('Q1169395').size).toBe(0);
  });

  it('lists nothing at a venue the run does not admit', () => {
    expect(linkTimesOf({ ...inputs, admitted: new Set() }, NOW).left('Q1169395').size).toBe(0);
  });
});

describe('statementTimeOf', () => {
  it('reads the earliest start and the latest end, and its causes once each', () => {
    const stated = (y: number, m: number, d: number, precision: number) => ({ time: { year: y, month: m, day: d, precision }, julian: false, circa: false });
    const time = statementTimeOf('Q1$aa', [stated(1892, 0, 0, 9), stated(1891, 0, 0, 9)], [stated(1990, 3, 18, 11)], ['Q2727213', 'Q2727213'], NOW);
    expect(time).toEqual({ statement: 'Q1$aa', from: year(1891), until: THEFT, causes: ['Q2727213'] });
  });

  it('reads one start whatever order the qualifiers come in, the more precise of two that begin on one day', () => {
    const stated = (y: number, m: number, d: number, precision: number) => ({ time: { year: y, month: m, day: d, precision }, julian: false, circa: false });
    const starts = [stated(1900, 0, 0, 9), stated(1900, 1, 1, 11)];
    const forward = statementTimeOf('Q1$aa', starts, [], [], NOW);
    expect(statementTimeOf('Q1$aa', [...starts].reverse(), [], [], NOW)).toEqual(forward);
    expect(forward.from).toEqual(day(1900, 1, 1));
  });
});
