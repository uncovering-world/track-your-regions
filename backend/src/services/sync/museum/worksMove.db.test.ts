import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { pool } from '../../../db/index.js';
import { MADE_COLUMNS, madeJsonSql } from '../../../db/workColumns.js';
import { upsertVenueTreasures } from './treasureWriter.js';
import type { ProcessedContent } from '../types.js';

/**
 * A work and its placement as the works domain file holds them (#2651, ADR-0225
 * decisions 7, 11, 12 and 26), executed against PostgreSQL through the run's own
 * upsert: the plan's comparison table for this move, one row per case.
 *
 * The works are the catalogue's own items (their QIDs read off the dev catalogue
 * on 2026-12-01, Step 0's M3 naming the shelved and handed-over ones); the
 * venues are the fixture's, with ids and references of its own. Everything is
 * deleted before and after.
 */

const VENUES = {
  britishMuseum: 9500, met: 9501, pergamonMuseum: 9502, louvre: 9503,
  israelMuseum: 9504, nationalRoman: 9505, vatican: 9506, santaMariaDellaVittoria: 9507,
} as const;
type Venue = keyof typeof VENUES;

const WORKS = {
  monaLisa: { externalId: 'Q12418', name: 'Mona Lisa', treasureType: 'painting', artists: ['Leonardo da Vinci'],
    made: { year: 1503, month: null, day: null, span: null, circa: false, until: { year: 1506, month: null, day: null, span: null, circa: false } }, imageUrl: null, sitelinksCount: 140 },
  // A work Wikidata dates to its century only: no item of the dev catalogue is named, so the fixture's.
  altarpiece: { externalId: 'Q9503001', name: 'Altarpiece of the 16th Century', treasureType: 'painting', artists: [],
    made: { year: 1550, month: null, day: null, span: 'century', circa: false }, imageUrl: null, sitelinksCount: 25 },
  pergamonAltar: { externalId: 'Q158058', name: 'Pergamon Altar', treasureType: 'altar', artists: [], made: null,
    imageUrl: null, sitelinksCount: 61, findSpot: { qid: 'Q18986', label: 'Pergamon' }, placedBy: 'venue_side' },
  rosettaStone: { externalId: 'Q48584', name: 'Rosetta Stone', treasureType: 'stele', artists: [], made: null,
    imageUrl: null, sitelinksCount: 90, findSpot: { qid: 'Q3077898', label: 'Fort Julien' } },
  deadSeaScrolls: { externalId: 'Q145780', name: 'Dead Sea scrolls', treasureType: 'manuscript', artists: [], made: null,
    imageUrl: null, sitelinksCount: 70, placedBy: 'shelf' },
  discobolus: { externalId: 'Q133732', name: 'Discobolus', treasureType: 'sculpture', artists: ['Myron'], made: null,
    imageUrl: null, sitelinksCount: 50 },
  greatWave: { externalId: 'Q252485', name: 'The Great Wave off Kanagawa', treasureType: 'print',
    artists: ['Katsushika Hokusai'], made: null, imageUrl: null, sitelinksCount: 90 },
  ecstasy: { externalId: 'Q1333433', name: 'Ecstasy of Saint Teresa', treasureType: 'sculpture',
    artists: ['Gian Lorenzo Bernini'], made: null, imageUrl: null, sitelinksCount: 40 },
} satisfies Record<string, ProcessedContent>;

type Source = { id: number; kind_id: number };
let artMuseums: Source;
let worship: Source;
let publicArt: Source;
const logs: number[] = [];

async function sourceNamed(name: string): Promise<Source> {
  const result = await pool.query<Source>('SELECT id, kind_id FROM experience_sources WHERE name = $1', [name]);
  expect(result.rowCount).toBe(1);
  return result.rows[0];
}

async function clear(): Promise<void> {
  await pool.query('DELETE FROM treasures WHERE external_id = ANY($1::text[])', [Object.values(WORKS).map(w => w.externalId)]);
  await pool.query('DELETE FROM experiences WHERE id = ANY($1::int[])', [Object.values(VENUES)]);
  if (logs.length > 0) await pool.query('DELETE FROM experience_sync_logs WHERE id = ANY($1::int[])', [logs]);
  logs.length = 0;
}

/** A venue in `source`'s kind, admitted and passed, and that source's run writing `works` there. */
async function run(venue: Venue, source: Source, works: ProcessedContent[]): Promise<void> {
  const id = VENUES[venue];
  await pool.query(
    `INSERT INTO experiences (id, name, location)
     VALUES ($1, $2, ST_SetSRID(ST_MakePoint(12.5, 41.9), 4326)) ON CONFLICT (id) DO NOTHING`,
    [id, venue],
  );
  await pool.query(
    `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, admission, curation_state, published_at)
     VALUES ($1, $2, $3, $4, 'admitted', 'verified', NOW()) ON CONFLICT DO NOTHING`,
    [id, source.kind_id, source.id, `Q${id}901`],
  );
  const log = (await pool.query<{ id: number }>(
    `INSERT INTO experience_sync_logs (source_id, status, started_at, mode) VALUES ($1, 'running', NOW(), 'live') RETURNING id`,
    [source.id],
  )).rows[0].id;
  logs.push(log);
  await upsertVenueTreasures(id, works, { fetched: new Map(), stored: new Map() },
    { syncLogId: log, withdrawalSkippedReason: 'a fixture run', sourceId: source.id }, []);
}

const work = async (externalId: string) => (await pool.query(
  `SELECT ${MADE_COLUMNS.join(', ')}, ${madeJsonSql('treasures')} AS made, found_at_item, found_at_label, metadata
     FROM treasures WHERE external_id = $1`, [externalId],
)).rows[0];

/** Each link of the work: the venue, whether it is here today, and what placed it. */
const placements = async (externalId: string) => (await pool.query(
  `SELECT et.experience_id AS venue, et.here_today, p.evidence, p.handed_by_source_id
     FROM treasures t
     JOIN experience_treasures et ON et.treasure_id = t.id
     JOIN experience_treasure_placements p ON p.link_id = et.id
    WHERE t.external_id = $1
    ORDER BY et.experience_id`, [externalId],
)).rows;

beforeAll(async () => {
  [artMuseums, worship, publicArt] = await Promise.all(
    ['Art Museums', 'Places of worship', 'Public art'].map(sourceNamed),
  );
  await clear();
  await run('louvre', artMuseums, [WORKS.monaLisa, WORKS.altarpiece]);
  await run('pergamonMuseum', artMuseums, [WORKS.pergamonAltar]);
  await run('britishMuseum', artMuseums, [WORKS.rosettaStone, WORKS.greatWave]);
  await run('met', artMuseums, [WORKS.greatWave]);
  await run('israelMuseum', artMuseums, [WORKS.deadSeaScrolls]);
  await run('nationalRoman', artMuseums, [{ ...WORKS.discobolus, placedBy: 'shelf' }]);
  await run('vatican', artMuseums, [WORKS.discobolus]);
  await run('santaMariaDellaVittoria', worship, [{
    ...WORKS.ecstasy,
    handedBy: { sourceId: publicArt.id, words: 'Public art: inside the Cornaro chapel, a work of a place of worship' },
  }]);
});

afterAll(async () => {
  await clear();
  await pool.end();
});

describe('a work as the works domain file holds it', () => {
  it('holds the Mona Lisa made from 1503 to 1506, as Wikidata states it (#3354)', async () => {
    expect(await work(WORKS.monaLisa.externalId)).toMatchObject({
      made_year: 1503, made_month: null, made_day: null, made_span: null, made_circa: false,
      made_until_year: 1506, made_until_month: null, made_until_day: null, made_until_span: null, made_until_circa: false, metadata: null,
      made: WORKS.monaLisa.made,
    });
  });

  it("keeps both ends of a curator's correction at the next run (#3354)", async () => {
    const corrected = { ...WORKS.monaLisa.made, until: { ...WORKS.monaLisa.made.until, year: 1519 } };
    const { rowCount } = await pool.query(
      "UPDATE treasures SET made_until_year = 1519, curated_fields = '{made}' WHERE external_id = $1", [WORKS.monaLisa.externalId],
    );
    expect(rowCount).toBe(1);
    await run('louvre', artMuseums, [WORKS.monaLisa, WORKS.altarpiece]);
    expect((await work(WORKS.monaLisa.externalId)).made).toEqual(corrected);
  });

  it('holds a work dated to its century as the century, never a year', async () => {
    expect(await work(WORKS.altarpiece.externalId)).toMatchObject({ made_year: 1550, made_span: 'century', made_until_year: null, made: WORKS.altarpiece.made });
  });

  it('holds where the Pergamon Altar was found, and that the venue placed it there', async () => {
    expect(await work(WORKS.pergamonAltar.externalId)).toMatchObject({
      found_at_item: 'Q18986', found_at_label: 'Pergamon', metadata: null,
    });
    expect(await placements(WORKS.pergamonAltar.externalId)).toEqual([
      { venue: VENUES.pergamonMuseum, here_today: true, evidence: 'venue_side', handed_by_source_id: null },
    ]);
  });

  it('holds where the Rosetta Stone was found, placed by its own statement', async () => {
    expect(await work(WORKS.rosettaStone.externalId)).toMatchObject({ found_at_item: 'Q3077898', found_at_label: 'Fort Julien' });
    expect(await placements(WORKS.rosettaStone.externalId)).toEqual([
      { venue: VENUES.britishMuseum, here_today: true, evidence: 'statement', handed_by_source_id: null },
    ]);
  });

  it('says the Dead Sea scrolls were placed by Wikipedia\'s shelf, on the placement and not the work', async () => {
    expect(await placements(WORKS.deadSeaScrolls.externalId)).toEqual([
      { venue: VENUES.israelMuseum, here_today: true, evidence: 'shelf', handed_by_source_id: null },
    ]);
    expect((await work(WORKS.deadSeaScrolls.externalId)).metadata).toBeNull();
  });

  it('reads the Discobolus right at each museum: shelved at one, stated at the other', async () => {
    expect(await placements(WORKS.discobolus.externalId)).toEqual([
      { venue: VENUES.nationalRoman, here_today: true, evidence: 'shelf', handed_by_source_id: null },
      { venue: VENUES.vatican, here_today: true, evidence: 'statement', handed_by_source_id: null },
    ]);
  });

  it('names Public art as the source that handed the Ecstasy of Saint Teresa over', async () => {
    expect(await placements(WORKS.ecstasy.externalId)).toEqual([
      { venue: VENUES.santaMariaDellaVittoria, here_today: true, evidence: 'hand_over', handed_by_source_id: publicArt.id },
    ]);
  });

  it('holds The Great Wave as one work with a link at each museum that holds an impression', async () => {
    const rows = await pool.query('SELECT 1 FROM treasures WHERE external_id = $1', [WORKS.greatWave.externalId]);
    expect(rows.rowCount).toBe(1);
    expect((await placements(WORKS.greatWave.externalId)).map(p => p.venue)).toEqual([VENUES.britishMuseum, VENUES.met]);
  });

  it('refuses a find spot that is no item, and a metadata key beside the credit', async () => {
    await expect(pool.query("UPDATE treasures SET found_at_item = 'Fort Julien' WHERE external_id = $1",
      [WORKS.rosettaStone.externalId])).rejects.toMatchObject({ code: '23514' });
    await expect(pool.query("UPDATE treasures SET metadata = '{\"placedBy\": \"wikipedia\"}' WHERE external_id = $1",
      [WORKS.deadSeaScrolls.externalId])).rejects.toMatchObject({ code: '23514' });
  });
});
