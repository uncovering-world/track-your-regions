/**
 * What a run stores about a work's own facts (#2651): when it was made, as
 * precisely as the source states it, in five columns that move as one claim,
 * and where a find was dug up, in two columns of its own that a kind which
 * never asks leaves as they stand. Resolved through the upsert's own column
 * list, as `treasureWriter.test.ts` resolves the gate.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../../../db/index.js', () => {
  const query = vi.fn();
  return {
    pool: { query },
    inTransaction: async (work: (client: unknown) => Promise<unknown>) => {
      await query('BEGIN');
      const result = await work({ query });
      await query('COMMIT');
      return result;
    },
  };
});
vi.mock('../curationDecay.js', () => ({ retirePassAfterNewContent: vi.fn() }));
vi.mock('./linkWithdrawal.js', () => ({ reconcileLinks: vi.fn().mockResolvedValue({ returned: [], withdrawn: [] }) }));

import { pool } from '../../../db/index.js';
import { retirePassAfterNewContent } from '../curationDecay.js';
import { upsertVenueTreasures } from './treasureWriter.js';
import type { TreasureCredits } from './treasureWriter.js';
import type { MadeDate } from '@tyr/shared/lifetime';
import { MADE_COLUMNS } from '../../../db/workColumns.js';
import type { ProcessedContent } from '../types.js';
import type { ImageCredit } from '../imageCredit.js';
import { madeRow, scriptedCatalogue } from './treasureWriter.fixtures.js';

const mockedQuery = pool.query as unknown as ReturnType<typeof vi.fn>;
const mockedRetire = retirePassAfterNewContent as unknown as ReturnType<typeof vi.fn>;
const EXPERIENCE_ID = 77;

const catalogue = scriptedCatalogue(mockedQuery);
const resetQueries = catalogue.reset;

const upsertMuseumTreasures = (
  experienceId: number, artworks: ProcessedContent[],
  credits: TreasureCredits = { fetched: new Map(), stored: new Map() },
) => upsertVenueTreasures(experienceId, artworks, credits, { syncLogId: 42, withdrawalSkippedReason: null, sourceId: 2 }, []);

function artwork(overrides: Partial<ProcessedContent> = {}): ProcessedContent {
  return {
    externalId: 'Q12418',
    name: 'Mona Lisa',
    treasureType: 'painting',
    artists: ['Leonardo da Vinci'],
    made: { year: 1503, month: null, day: null, span: null, circa: false },
    imageUrl: 'https://upload.wikimedia.org/wikipedia/commons/6/6a/Mona_Lisa.jpg',
    sitelinksCount: 140,
    ...overrides,
  };
}

/** A work the catalogue does not hold yet, and whether its link is new. */
const scriptWorks = (link: 'new' | 'already linked') =>
  catalogue.writes({ id: 900, name: 'Mona Lisa' }, { link_id: 1900, inserted: link === 'new', hidden: false });

const treasureCall = () => catalogue.workCalls()[0];

/** What the insert binds for a column, resolved through the statement's own column list. */
function written(column: string): unknown {
  const sql = String(treasureCall()[0]);
  const columns = /INSERT INTO treasures \(([\s\S]*?)\) VALUES \(([\s\S]*?)\)\s*ON CONFLICT/.exec(sql)!;
  const index = columns[1].split(',').map(c => c.trim()).indexOf(column);
  const value = splitTopLevel(columns[2])[index];
  const param = /^\$(\d+)/.exec(value);
  return param ? (treasureCall()[1] as unknown[])[Number(param[1]) - 1] : value;
}

/** A VALUES list split at its top-level commas, so a CASE or a call inside counts as one value. */
function splitTopLevel(values: string): string[] {
  const out: string[] = [];
  let depth = 0; let word = 0; let current = '';
  for (const part of values.split(/(\(|\)|,|\bCASE\b|\bEND\b)/)) {
    if (part === '(') depth++;
    if (part === ')') depth--;
    if (part === 'CASE') word++;
    if (part === 'END') word--;
    if (part === ',' && depth === 0 && word === 0) { out.push(current.trim()); current = ''; continue; }
    current += part;
  }
  out.push(current.trim());
  return out;
}

/** What the upsert binds for the made date: its first date's five columns, then its last's. */
const madeWritten = (): unknown[][] => [MADE_COLUMNS.slice(0, 5).map(written), MADE_COLUMNS.slice(5).map(written)];
const NO_DATE = [null, null, null, null, false];

describe('what a run stores about where a find was dug up', () => {
  beforeEach(() => {
    resetQueries();
    mockedRetire.mockReset();
  });

  const FILE = 'http://commons.wikimedia.org/wiki/Special:FilePath/Mona%20Lisa.jpg';
  const CREDIT: ImageCredit = {
    author: 'Mbzt',
    license: 'CC BY-SA 4.0',
    licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0',
    detailsUrl: 'https://commons.wikimedia.org/wiki/File:Mona_Lisa.jpg',
  };

  /** The Rosetta Stone (Q48584), shown in London and found at Fort Julien (Q3077898). */
  const find = (overrides: Partial<ProcessedContent> = {}): ProcessedContent => artwork({
    externalId: 'Q48584',
    name: 'Rosetta Stone',
    treasureType: 'stele',
    artists: [],
    made: null,
    imageUrl: null,
    sitelinksCount: 90,
    findSpot: { qid: 'Q3077898', label: 'Fort Julien' },
    ...overrides,
  });

  it('writes the find spot to its two columns, and keeps the metadata to the credit', async () => {
    scriptWorks('new');

    await upsertMuseumTreasures(EXPERIENCE_ID, [find({ imageUrl: FILE })], {
      fetched: new Map([[FILE, CREDIT]]), stored: new Map(),
    });

    expect(written('found_at_item')).toBe('Q3077898');
    expect(written('found_at_label')).toBe('Fort Julien');
    // The credit alone, which the table's CHECK holds it to.
    expect(JSON.parse(String(written('metadata')))).toEqual({ imageCredit: CREDIT });
  });

  it('stores nothing in the metadata of a find with no picture', async () => {
    scriptWorks('new');

    await upsertMuseumTreasures(EXPERIENCE_ID, [find()]);

    expect(written('metadata')).toBeNull();
  });

  it('keeps a stored find spot where the run is of a kind that never asks, and writes it where it asks', async () => {
    // A treasure is global by `external_id` (ADR-0025) and two kinds write the
    // same object: an ancient sculpture in the Louvre is a work of the Art
    // Museums run and a find of the Archaeology run. The art run asks nothing,
    // so the statement keeps the stored spot; otherwise the two runs would take
    // the find spot off each other's row on every pass.
    scriptWorks('already linked');
    await upsertMuseumTreasures(EXPERIENCE_ID, [artwork()]);
    const sql = String(treasureCall()[0]);
    const onUpdate = sql.slice(sql.indexOf('DO UPDATE SET'));
    const asked = /found_at_item = CASE WHEN \$(\d+)::boolean THEN EXCLUDED\.found_at_item ELSE treasures\.found_at_item END/
      .exec(onUpdate);
    expect(asked).not.toBeNull();
    expect(onUpdate).toContain(`found_at_label = CASE WHEN $${asked![1]}::boolean THEN EXCLUDED.found_at_label ELSE treasures.found_at_label END`);
    expect((treasureCall()[1] as unknown[])[Number(asked![1]) - 1]).toBe(false);

    resetQueries();
    scriptWorks('already linked');
    await upsertMuseumTreasures(EXPERIENCE_ID, [find({ findSpot: null })]);
    // A kind that read the item and found no discovery place clears it: the one way a spot goes.
    expect((treasureCall()[1] as unknown[])[Number(asked![1]) - 1]).toBe(true);
    expect(written('found_at_item')).toBeNull();
  });

  it('lets the find spot follow the source through a curator\'s claim', async () => {
    // The claim is about a photograph or a title; the find spot is about the
    // object, so a P189 correction reaches a work whose picture a curator chose.
    scriptWorks('already linked');
    await upsertMuseumTreasures(EXPERIENCE_ID, [find()]);
    const sql = String(treasureCall()[0]);
    const spot = sql.slice(sql.indexOf('found_at_item = CASE'), sql.indexOf('updated_at = NOW()'));
    expect(spot).not.toContain('text[]');
  });

  const STORED_ROSETTA = {
    external_id: 'Q48584', name: 'Rosetta Stone', artists: [],
    ...madeRow(null),
    image_url: null, curated_fields: [],
    found_at_item: 'Q3077898', found_at_label: 'Fort Julien',
  };

  it('reports a moved find spot the way it reports a moved credit', async () => {
    // A discovery place could arrive, change or go away with nothing in the
    // record: a curator reading a gated source's changeset saw the work and not
    // the ground it came out of (#887).
    catalogue.holds([STORED_ROSETTA]);
    catalogue.writes({ id: 900, name: 'Rosetta Stone' });

    const delta = await upsertMuseumTreasures(EXPERIENCE_ID, [find({
      findSpot: { qid: 'Q13217298', label: 'Rashid' },
    })]);

    expect(delta.changed[0].fields).toContainEqual({
      field: 'found_at',
      old: { qid: 'Q3077898', label: 'Fort Julien' },
      new: { qid: 'Q13217298', label: 'Rashid' },
      significance: 'minor',
      curatedConflict: false,
      held: false,
    });
  });

  it('reports a find spot taken away, which is the only way one ever goes', async () => {
    catalogue.holds([STORED_ROSETTA]);
    catalogue.writes({ id: 900, name: 'Rosetta Stone' });

    const delta = await upsertMuseumTreasures(EXPERIENCE_ID, [find({ findSpot: null })]);

    expect(delta.changed[0].fields).toContainEqual(expect.objectContaining({
      field: 'found_at', old: { qid: 'Q3077898', label: 'Fort Julien' }, new: null,
    }));
  });

  it('says nothing about a find spot a run of another kind never read', async () => {
    // The art and worship runs offer none, the upsert keeps what the row holds,
    // and an entry here would report a change nobody made.
    catalogue.holds([{ ...STORED_ROSETTA, external_id: 'Q12418', name: 'Mona Lisa' }]);
    catalogue.writes({ id: 900, name: 'Mona Lisa' });

    const delta = await upsertMuseumTreasures(EXPERIENCE_ID, [artwork({ made: null, artists: [], imageUrl: null })]);

    const fields = delta.changed[0]?.fields ?? [];
    expect(fields.map((f) => f.field)).not.toContain('found_at');
  });
});

describe("what a run stores about when a work was made", () => {
  const BEGUN: MadeDate = { year: 1494, month: null, day: null, span: null, circa: false };
  const SUPPER: MadeDate = { ...BEGUN, until: { ...BEGUN, year: 1498 } };

  beforeEach(() => {
    resetQueries();
    mockedRetire.mockReset();
  });

  it('writes a date stated to the year as that year', async () => {
    scriptWorks('new');
    await upsertMuseumTreasures(EXPERIENCE_ID, [artwork()]);
    expect(madeWritten()).toEqual([[1503, null, null, null, false], NO_DATE]);
  });

  it('writes a work dated to its century as the century, never a year', async () => {
    scriptWorks('new');
    await upsertMuseumTreasures(EXPERIENCE_ID, [artwork({
      made: { year: 1550, month: null, day: null, span: 'century', circa: false },
    })]);
    expect(madeWritten()).toEqual([[1550, null, null, 'century', false], NO_DATE]);
  });

  it('writes a statue carved about 100 BC as about 100 BC', async () => {
    scriptWorks('new');
    await upsertMuseumTreasures(EXPERIENCE_ID, [artwork({
      externalId: 'Q900960', name: 'Statue Carved About 100 BC', made: { year: -100, month: null, day: null, span: null, circa: true },
    })]);
    expect(madeWritten()).toEqual([[-100, null, null, null, true], NO_DATE]);
  });

  it('writes the Last Supper from 1494 to 1498, both ends', async () => {
    scriptWorks('new');
    await upsertMuseumTreasures(EXPERIENCE_ID, [artwork({ externalId: 'Q128910', name: 'The Last Supper', made: SUPPER })]);
    expect(madeWritten()).toEqual([[1494, null, null, null, false], [1498, null, null, null, false]]);
  });

  it('reports a work whose range alone changed, and one whose range is as held not at all', async () => {
    const heldAs = async (made: MadeDate) => {
      catalogue.holds([{ external_id: 'Q12418', name: 'Mona Lisa', artists: [], ...madeRow(made), image_url: null, curated_fields: [] }]);
      catalogue.writes({ id: 900, name: 'Mona Lisa' });
      const delta = await upsertMuseumTreasures(EXPERIENCE_ID, [artwork({ made: SUPPER, artists: [], imageUrl: null })]);
      return delta.changed[0]?.fields.filter((f) => f.field === 'made') ?? [];
    };
    expect(await heldAs(BEGUN)).toEqual([expect.objectContaining({ old: BEGUN, new: SUPPER })]);
    expect(await heldAs(SUPPER)).toEqual([]);
  });

  it('writes nothing for a work nobody dates', async () => {
    scriptWorks('new');
    await upsertMuseumTreasures(EXPERIENCE_ID, [artwork({ made: null })]);
    expect(madeWritten()).toEqual([NO_DATE, NO_DATE]);
  });

  describe('a range that adds a last date to the one readers see (ADR-0306 decision 9)', () => {
    const at = (year: number, rest: Partial<MadeDate> = {}): MadeDate => ({ year, month: null, day: null, span: null, circa: false, ...rest });
    /** How the run files the date of a work readers see under a gated source, and whether the write keeps the work's own. */
    const filed = async (shown: MadeDate, read: MadeDate, stored: Record<string, unknown> = {}) => {
      resetQueries();
      catalogue.holds([{ external_id: 'Q12418', name: 'Mona Lisa', artists: [], ...madeRow(shown), image_url: null, curated_fields: [], held: true, ...stored }]);
      catalogue.writes({ id: 900, name: 'Mona Lisa' });
      const delta = await upsertMuseumTreasures(EXPERIENCE_ID, [artwork({ made: read, artists: [], imageUrl: null })]);
      const field = delta.changed[0]?.fields.find((f) => f.field === 'made');
      const kept = (treasureCall()[1] as unknown[]).some((param) => Array.isArray(param) && param.includes('made'));
      if (!field) return 'no change';
      const flags = [field.held && 'asked', field.curatedConflict && 'claimed', field.passedTheGate].filter(Boolean).join();
      return `${flags}, ${kept ? 'kept' : 'written'}`;
    };

    it.each<[string, MadeDate, MadeDate]>([
      ['the Mona Lisa, about 1503', at(1503, { circa: true }), at(1503, { until: at(1506) })],
      ['the Last Supper, the 1490s', at(1490, { span: 'decade' }), SUPPER],
      ['Sunflowers, 1888, inside its range', at(1888), at(1887, { until: at(1889) })],
      ['the Discobolus, about 450 BC, at the end of its range', at(-450, { span: 'decade' }), at(-460, { until: at(-450) })],
    ])('is written unasked, and says why: %s', async (_name, shown, read) => {
      expect(await filed(shown, read)).toBe('first-date, written');
      expect(await filed(read, read)).toBe('no change');
    });

    it.each<[string, MadeDate, MadeDate]>([
      ['the Dance of Life, 2000 and 1899 to 1900', at(2000), at(1899, { until: at(1900) })],
      ['a date before the range', at(1490), SUPPER],
      ['a range in place of a range', at(1495, { until: at(1498) }), SUPPER],
      ['a range that shrinks to one date', SUPPER, at(1494)],
      ['another single date', at(1494, { circa: true }), at(1494)],
    ])('is asked as before: %s', async (_name, shown, read) => {
      expect(await filed(shown, read)).toBe('asked, kept');
    });

    it("keeps a curator's date, claimed or answered on a card", async () => {
      expect(await filed(at(1494), SUPPER, { curated_fields: ['made'] })).toBe('claimed, kept');
      expect(await filed(at(1494), SUPPER, { made_answered: true })).toBe('asked, kept');
    });
  });

  it('keeps its first date and its last under one claim, made', async () => {
    scriptWorks('already linked');
    await upsertMuseumTreasures(EXPERIENCE_ID, [artwork()]);
    const sql = String(treasureCall()[0]);
    const onUpdate = sql.slice(sql.indexOf('DO UPDATE SET'));
    for (const column of MADE_COLUMNS) {
      expect(onUpdate).toMatch(new RegExp(`${column} = CASE WHEN \\('made' = ANY\\(\\$\\d+::text\\[\\]\\)\\) THEN treasures\\.${column} ELSE EXCLUDED\\.${column} END`));
    }
  });
});

describe('a fact its item states several times (ADR-0341)', () => {
  beforeEach(resetQueries);

  // Réunion de famille by Bazille (Q325981) states two photographs of itself.
  const on = (year: number): MadeDate => ({ year, month: null, day: null, span: null, circa: false });
  const [first, held] = ['A', 'B'].map(name => `http://commons.wikimedia.org/wiki/Special:FilePath/${name}.jpg`);
  const credit = (author: string): ImageCredit => ({ author, license: 'CC BY 4.0', licenseUrl: null, detailsUrl: null });
  const row = { external_id: 'Q12418', name: 'Mona Lisa', artists: ['Leonardo da Vinci'], ...madeRow(on(1877)), image_url: held, image_credit: credit('Whoever took B'), curated_fields: [], held: true };
  const run = async (more: Partial<ProcessedContent>, stored: Record<string, unknown> = {}) => {
    catalogue.holds([{ ...row, ...stored }]);
    catalogue.writes({ id: 900, name: 'Mona Lisa' });
    const { changed } = await upsertMuseumTreasures(EXPERIENCE_ID, [artwork({ made: on(1879), imageUrl: first, ...more })],
      { fetched: new Map([[first, credit('Whoever took A')]]), stored: new Map() });
    return changed.flatMap(({ fields }) => fields.map(({ field, held: asked, curatedConflict }) => `${field} ${asked ? 'asked' : ''}${curatedConflict ? 'claimed' : ''}`));
  };
  const BOTH = { imageUrl: [first, held], made: [on(1879), on(1877)] };

  it('stays what the work holds while the item states it, the picture with its credit, and nothing is asked', async () => {
    expect(await run({ stated: BOTH })).toEqual([]);
    expect(madeWritten()[0]).toEqual([1877, null, null, null, false]);
    expect(written('image_url')).toBe(held);
    expect(JSON.parse(String(written('metadata')))).toEqual({ imageCredit: credit('Whoever took B') });
  });

  it('is asked about once the item states it no more', async () => {
    expect(await run({ stated: { imageUrl: [first], made: [on(1879)] } })).toEqual(['made asked', 'image_url asked', 'metadata.imageCredit asked']);
  });

  it("leaves a curator's claim as it is, and the run's own value beside it", async () => {
    expect(await run({ stated: BOTH }, { curated_fields: ['made', 'image_url'] })).toEqual(['made claimed', 'image_url claimed']);
  });
});
