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
    pool: { query, connect: vi.fn(async () => ({ query, release: vi.fn() })) },
    rollbackQuietly: vi.fn(),
  };
});
vi.mock('../curationDecay.js', () => ({ retirePassAfterNewContent: vi.fn() }));
vi.mock('./linkWithdrawal.js', () => ({ reconcileLinks: vi.fn().mockResolvedValue({ returned: [], withdrawn: [] }) }));

import { pool } from '../../../db/index.js';
import { retirePassAfterNewContent } from '../curationDecay.js';
import { upsertVenueTreasures } from './treasureWriter.js';
import type { TreasureCredits } from './treasureWriter.js';
import type { ProcessedContent } from '../types.js';
import type { ImageCredit } from '../imageCredit.js';

const mockedQuery = pool.query as unknown as ReturnType<typeof vi.fn>;
const mockedRetire = retirePassAfterNewContent as unknown as ReturnType<typeof vi.fn>;
const EXPERIENCE_ID = 77;

const resetQueries = () => {
  mockedQuery.mockReset();
  mockedQuery.mockResolvedValue({ rows: [] });
};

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

/** What the museum's works looked like before the run, and whether these are its first works (ADR-0230). */
function scriptStored(rows: unknown[]) {
  mockedQuery.mockResolvedValueOnce({ rows });
  mockedQuery.mockResolvedValueOnce({ rows: [{ first: false }] });
}

/** The snapshot, then the upsert's answer and the link's: a new link returns its row. */
function scriptWorks(link: 'new' | 'already linked') {
  scriptStored([]);
  mockedQuery.mockResolvedValueOnce({ rows: [{ id: 900, name: 'Mona Lisa' }] });
  mockedQuery.mockResolvedValueOnce({ rows: link === 'new' ? [{ treasure_id: 900 }] : [] });
}

// Past the two reads that open the call.
const treasureCall = () => mockedQuery.mock.calls[2];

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

/** The five columns the upsert binds for the made date. */
const madeWritten = (): unknown[] => ['made_year', 'made_month', 'made_day', 'made_span', 'made_circa'].map(written);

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
    expect(spot).not.toContain('curated_fields');
    expect(spot).not.toContain('requires_curation');
  });

  const STORED_ROSETTA = {
    external_id: 'Q48584', name: 'Rosetta Stone', artists: [],
    made_year: null, made_month: null, made_day: null, made_span: null, made_circa: false,
    image_url: null, curated_fields: [],
    found_at_item: 'Q3077898', found_at_label: 'Fort Julien',
  };

  it('reports a moved find spot the way it reports a moved credit', async () => {
    // A discovery place could arrive, change or go away with nothing in the
    // record: a curator reading a gated source's changeset saw the work and not
    // the ground it came out of (#887).
    scriptStored([STORED_ROSETTA]);
    mockedQuery.mockResolvedValueOnce({ rows: [{ id: 900, name: 'Rosetta Stone' }] });
    mockedQuery.mockResolvedValueOnce({ rows: [] });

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
    scriptStored([STORED_ROSETTA]);
    mockedQuery.mockResolvedValueOnce({ rows: [{ id: 900, name: 'Rosetta Stone' }] });
    mockedQuery.mockResolvedValueOnce({ rows: [] });

    const delta = await upsertMuseumTreasures(EXPERIENCE_ID, [find({ findSpot: null })]);

    expect(delta.changed[0].fields).toContainEqual(expect.objectContaining({
      field: 'found_at', old: { qid: 'Q3077898', label: 'Fort Julien' }, new: null,
    }));
  });

  it('says nothing about a find spot a run of another kind never read', async () => {
    // The art and worship runs offer none, the upsert keeps what the row holds,
    // and an entry here would report a change nobody made.
    scriptStored([{ ...STORED_ROSETTA, external_id: 'Q12418', name: 'Mona Lisa' }]);
    mockedQuery.mockResolvedValueOnce({ rows: [{ id: 900, name: 'Mona Lisa' }] });
    mockedQuery.mockResolvedValueOnce({ rows: [] });

    const delta = await upsertMuseumTreasures(EXPERIENCE_ID, [artwork({ made: null, artists: [], imageUrl: null })]);

    const fields = delta.changed[0]?.fields ?? [];
    expect(fields.map((f) => f.field)).not.toContain('found_at');
  });
});

describe("what a run stores about when a work was made", () => {
  beforeEach(() => {
    resetQueries();
    mockedRetire.mockReset();
  });

  it('writes a date stated to the year as that year', async () => {
    scriptWorks('new');
    await upsertMuseumTreasures(EXPERIENCE_ID, [artwork()]);
    expect(madeWritten()).toEqual([1503, null, null, null, false]);
  });

  it('writes a work dated to its century as the century, never a year', async () => {
    scriptWorks('new');
    await upsertMuseumTreasures(EXPERIENCE_ID, [artwork({
      made: { year: 1550, month: null, day: null, span: 'century', circa: false },
    })]);
    expect(madeWritten()).toEqual([1550, null, null, 'century', false]);
  });

  it('writes a statue carved about 100 BC as about 100 BC', async () => {
    scriptWorks('new');
    await upsertMuseumTreasures(EXPERIENCE_ID, [artwork({
      externalId: 'Q900960', name: 'Statue Carved About 100 BC', made: { year: -100, month: null, day: null, span: null, circa: true },
    })]);
    expect(madeWritten()).toEqual([-100, null, null, null, true]);
  });

  it('writes nothing for a work nobody dates', async () => {
    scriptWorks('new');
    await upsertMuseumTreasures(EXPERIENCE_ID, [artwork({ made: null })]);
    expect(madeWritten()).toEqual([null, null, null, null, false]);
  });

  it('keeps all five columns under one claim, made', async () => {
    scriptWorks('already linked');
    await upsertMuseumTreasures(EXPERIENCE_ID, [artwork()]);
    const sql = String(treasureCall()[0]);
    const onUpdate = sql.slice(sql.indexOf('DO UPDATE SET'));
    for (const column of ['made_year', 'made_month', 'made_day', 'made_span', 'made_circa']) {
      expect(onUpdate).toContain(`${column} = CASE WHEN ('made' = ANY(treasures.curated_fields))`);
      expect(onUpdate).toContain(`THEN treasures.${column} ELSE EXCLUDED.${column} END`);
    }
  });
});
