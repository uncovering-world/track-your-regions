import { describe, expect, it } from 'vitest';
import type { PoolClient } from 'pg';
import type { LockedExperience } from './experienceWriter.js';
import {
  closedStanding, standingFromFounding, standingTakenBack, writePlacePeriods, writeRecordPeriods, type SourcedDate, type SourcedPeriod,
} from './placePeriodsWriter.js';

/**
 * A curator's *lost*, and taking it back, as standing periods (ADR-0217
 * decision 5, #2584): the Kakhovka Dam, standing since 1956 until a curator
 * judges it lost; the Cathedral of Christ the Saviour in Moscow, which stood
 * from 1883 until 1931 and stands again since 2000; and the Jeddah Tower,
 * whose opening is still ahead.
 */

const TODAY = { year: 2026, month: 11, day: 18 };
const on = (year: number): SourcedDate => ({ year, month: null, day: null, span: null, circa: false, property: 'P571', statement: null });
const open = (from: SourcedDate | null): SourcedPeriod => ({ from, ended: false, until: null, ending: null, what: null });
const ended = (from: SourcedDate | null, until: SourcedDate | null): SourcedPeriod =>
  ({ from, ended: true, until, ending: until ? 'demolished' : null, what: null });
const UNDATED_END = ended(null, null);

describe('closedStanding', () => {
  it('ends the open period at a date not known, keeping its start', () => {
    expect(closedStanding([open(on(1956))], TODAY)).toEqual([ended(on(1956), null)]);
  });

  it('ends only the open period of a place that stood twice', () => {
    const cathedral = [ended(on(1883), on(1931)), open(on(2000))];
    expect(closedStanding(cathedral, TODAY)).toEqual([ended(on(1883), on(1931)), ended(on(2000), null)]);
  });

  it('gives a place with no period one that ended, its dates not known', () => {
    expect(closedStanding([], TODAY)).toEqual([UNDATED_END]);
  });

  it('drops a period that begins on a day still ahead, since none both begins ahead and has ended', () => {
    expect(closedStanding([open(on(2028))], TODAY)).toEqual([UNDATED_END]);
  });

  it('takes the day of a list that already ended back to none when the curator gives none', () => {
    const pillar = [ended(on(1809), on(1966))];
    expect(closedStanding(pillar, TODAY)).toEqual([ended(on(1809), null)]);
  });

  it('ends the last period on the curator\'s day and word, and changes the end of a place already gone', () => {
    const day = { year: 2023, month: 6, day: 6, span: null, circa: false, property: null, statement: null };
    expect(closedStanding([open(on(1956))], TODAY, { until: day, ending: 'destroyed' }))
      .toEqual([{ ...open(on(1956)), ended: true, until: day, ending: 'destroyed' }]);
    const pillar = [ended(on(1809), on(1966))];
    expect(closedStanding(pillar, TODAY, { until: null, ending: 'destroyed' }))
      .toEqual([{ ...pillar[0], until: null, ending: 'destroyed' }]);
  });
});

describe('standingFromFounding (#3174)', () => {
  it('moves the Gemäldegalerie\'s standing, read from its founding of 1930, to the 1830 a curator gives, and keeps the rest', () => {
    expect(standingFromFounding([open(on(1930))], on(1930), on(1830), TODAY)).toEqual([open(on(1830))]);
    expect(standingFromFounding([ended(on(1930), on(1943)), open(on(1998))], on(1930), on(1830), TODAY))
      .toEqual([ended(on(1830), on(1943)), open(on(1998))]);
  });

  it('moves nothing where the start is the building\'s own, the founding is taken off or set first, or the move breaks the list', () => {
    expect(standingFromFounding([open(on(1560))], on(1765), on(1581), TODAY)).toBeNull();
    expect(standingFromFounding([open(on(1930))], on(1930), null, TODAY)).toBeNull();
    expect(standingFromFounding([open(on(1930))], null, on(1830), TODAY)).toBeNull();
    expect(standingFromFounding([open(on(1930))], on(1930), on(1930), TODAY)).toBeNull();
    expect(standingFromFounding([], on(1930), on(1830), TODAY)).toBeNull();
    // A start after the period's own end is no list the shared rule takes.
    expect(standingFromFounding([ended(on(1930), on(1943)), open(on(1998))], on(1930), on(1950), TODAY)).toBeNull();
  });
});

describe('standingTakenBack', () => {
  it('opens the last period again, keeping its start', () => {
    expect(standingTakenBack([ended(on(1956), null)])).toEqual([open(on(1956))]);
    expect(standingTakenBack([ended(on(1883), on(1931)), ended(on(2000), null)]))
      .toEqual([ended(on(1883), on(1931)), open(on(2000))]);
  });

  it('keeps an open period of the curator\'s where only an undated end was held, so a run cannot undo it', () => {
    expect(standingTakenBack([UNDATED_END])).toEqual([open(null)]);
    expect(standingTakenBack([])).toEqual([open(null)]);
  });
});

describe('a past position through the writer (#2893)', () => {
  // No write is reached: each refusal comes before the client is asked for one; the record is the place's.
  const client = {
    query: async (sql: string) => {
      if (sql.startsWith('SELECT 1 FROM source_records')) return { rowCount: 1, rows: [{}] };
      throw new Error('no write expected');
    },
  } as unknown as PoolClient;
  const lock = { id: 1 } as unknown as LockedExperience;
  const by = { sourceId: 11, decidedBy: 7 };
  const ARCH = { lat: 37.9369, lon: 58.38 };

  it('writes a place\'s past positions only through writePastPositions, which asks the rule both sides apply', async () => {
    await expect(writePlacePeriods(client, lock, 'sited', [{ ...ended(on(1998), on(2010)), ending: null, at: ARCH }], by))
      .rejects.toThrow(/writePastPositions/);
  });

  it('refuses a point on any other period, and a past position with none or on Null Island', async () => {
    await expect(writePlacePeriods(client, lock, 'stood', [{ ...open(on(1998)), at: ARCH }], by)).rejects.toThrow(/point on the planet/);
    await expect(writeRecordPeriods(client, lock, 1, { sited: [{ ...ended(on(1998), on(2010)), ending: null }] }))
      .rejects.toThrow(/point on the planet/);
    await expect(writeRecordPeriods(client, lock, 1, { sited: [{ ...ended(on(1998), on(2010)), ending: null, at: { lat: 0, lon: 0 } }] }))
      .rejects.toThrow(/point on the planet/);
  });
});

describe('a named use through the writer (#3133)', () => {
  /** A client that keeps every statement it is sent, and answers none. */
  const recording = () => {
    const sent: { sql: string; params: unknown[] }[] = [];
    const client = { query: async (sql: string, params: unknown[] = []) => { sent.push({ sql, params }); return { rows: [], rowCount: 0 }; } };
    return { sent, client: client as unknown as PoolClient };
  };
  const lock = { id: 1 } as unknown as LockedExperience;
  const by = { sourceId: 11, decidedBy: 7 };
  // Hagia Sophia's museum from 1935 until 2020, read from its class: not in worship.
  const MUSEUM: SourcedPeriod = { ...ended(on(1935), on(2020)), ending: null, what: 'not-in-worship', useClass: 'Q33506' };

  it('writes a named use with its item, the item in its own column', async () => {
    const { sent, client } = recording();
    await writePlacePeriods(client, lock, 'used', [MUSEUM], by);
    const insert = sent.find((one) => one.sql.includes('INSERT INTO place_periods'));
    expect(JSON.parse(insert?.params[1] as string)).toMatchObject([{ says: 'used', what: 'not-in-worship', use_class: 'Q33506' }]);
    // A curator's own use names no item.
    const own = recording();
    await writePlacePeriods(own.client, lock, 'used', [{ ...MUSEUM, what: 'church', useClass: undefined }], by);
    expect(JSON.parse(own.sent.find((one) => one.sql.includes('INSERT'))?.params[1] as string)).toMatchObject([{ what: 'church', use_class: null }]);
  });

  it('refuses an item on a use that names none, on any other list, and an item that is no Wikidata item', async () => {
    const refused = [
      ['used', { ...MUSEUM, what: null }],
      ['stood', { ...MUSEUM, what: null }],
      ['closed', { ...MUSEUM, what: null }],
      ['used', { ...MUSEUM, useClass: 'museum' }],
      ['used', { ...MUSEUM, useClass: 'Q0' }],
      ['used', { ...MUSEUM, useClass: 'Q33506 ' }],
    ] as const;
    for (const [says, period] of refused) {
      const { sent, client } = recording();
      await expect(writePlacePeriods(client, lock, says, [period], by)).rejects.toThrow(/names the item it was read from/);
      expect(sent).toEqual([]);
    }
  });
});
