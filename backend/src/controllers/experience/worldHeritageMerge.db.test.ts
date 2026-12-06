import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { pool } from '../../db/index.js';
import { joinPlacesClaimingOneItem } from './equalItemMerges.js';
import { undoMerge } from './placeMerge.js';
import { writeComponentLines } from '../../services/sync/componentLineWriter.js';

/**
 * A World Heritage site of one line is its one Wikidata item (#1248,
 * ADR-0088), against PostgreSQL. Chartres Cathedral is a World Heritage row
 * (81, one line) and a place of worship (Q9831083) thirty metres apart: they
 * merge, to one place at the site's coordinate. A serial site of two lines,
 * a whole (ADR-0203), and a site whose id resolves to two items merge with
 * nothing. Only the World Heritage run writes lines (#2652): a place of
 * worship stands at its coordinate alone.
 */

const CHARTRES = 9830;
const CHARTRES_WORSHIP = 9831;
const SERIAL = 9832;
const SERIAL_WORSHIP = 9833;
const TWO_ITEMS = 9834;
const TWO_ITEMS_WORSHIP = 9835;
const PLACES = [CHARTRES, CHARTRES_WORSHIP, SERIAL, SERIAL_WORSHIP, TWO_ITEMS, TWO_ITEMS_WORSHIP];
const CURATOR = '00000000-0000-4000-8000-000000009830';
const UNESCO = 'UNESCO World Heritage Sites';

async function clear(): Promise<void> {
  await pool.query('DELETE FROM experience_merges WHERE survivor_id = ANY($1) OR folded_id = ANY($1)', [PLACES]);
  await pool.query('UPDATE experiences SET merged_into_id = NULL WHERE id = ANY($1)', [PLACES]);
  await pool.query('DELETE FROM experience_curation_log WHERE experience_id = ANY($1)', [PLACES]);
  await pool.query('DELETE FROM experiences WHERE id IN (SELECT part_id FROM experience_parts WHERE whole_id = ANY($1))', [PLACES]);
  await pool.query('DELETE FROM experiences WHERE id = ANY($1)', [PLACES]);
  await pool.query('DELETE FROM users WHERE uuid = $1', [CURATOR]);
}

/** A place and its record in `source`; a World Heritage site's lines written as its run writes them. */
async function place(
  id: number, source: string, externalId: string, items: string[] | null, lines: Array<[string, number, number]>,
): Promise<void> {
  const [, lon, lat] = lines[0];
  await pool.query(
    `INSERT INTO experiences (id, name, location)
     VALUES ($1, 'World Heritage merge fixture', ST_SetSRID(ST_MakePoint($2, $3), 4326))`,
    [id, lon, lat],
  );
  const membership = await pool.query<{ source_id: number }>(
    `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at, wikidata_items)
     SELECT $1, s.kind_id, s.id, $2, 'auto', NOW(), $3 FROM experience_sources s WHERE s.name = $4 RETURNING source_id`,
    [id, externalId, items, source],
  );
  if (source !== UNESCO) return;
  await writeComponentLines(
    id, lines.map(([ref, lineLon, lineLat]) => ({ ref, name: ref, lon: lineLon, lat: lineLat })),
    { sourceId: membership.rows[0].source_id, syncLogId: null },
  );
}

const coordinates = async (ids: number[]) => (await pool.query<{ lon: number; lat: number }>(
  'SELECT ST_X(location) AS lon, ST_Y(location) AS lat FROM experiences WHERE id = ANY($1::int[]) ORDER BY id', [ids],
)).rows.map(row => [row.lon, row.lat]);

/** The places the site's list lines are on: the site itself for a site of one line. */
const linesOn = async (site: number) => (await pool.query<{ experience_id: number }>(
  'SELECT experience_id FROM source_records WHERE source_id = 10 AND whole_id = $1 ORDER BY external_id', [site],
)).rows.map(row => row.experience_id);

beforeEach(async () => {
  await clear();
  const worship = 'Places of worship';
  await place(CHARTRES, UNESCO, '9830', ['Q9831083'], [['81-001', 1.4878, 48.4477]]);
  await place(CHARTRES_WORSHIP, worship, 'Q9831083', null, [['Q9831083', 1.4876, 48.4479]]);
  await place(SERIAL, UNESCO, '9832', ['Q9833083'], [['9832-001', 10, 10], ['9832-002', 10.01, 10.01]]);
  await place(SERIAL_WORSHIP, worship, 'Q9833083', null, [['Q9833083', 10, 10]]);
  await place(TWO_ITEMS, UNESCO, '9834', ['Q9835083', 'Q9835084'], [['9834-001', 20, 20]]);
  await place(TWO_ITEMS_WORSHIP, worship, 'Q9835083', null, [['Q9835083', 20, 20]]);
});

afterAll(async () => {
  await clear();
  await pool.end();
});

describe('a World Heritage site of one line and its one item (ADR-0088)', () => {
  it('merges with the place of worship sharing its item, to one place, and with nothing else', async () => {
    const report = await joinPlacesClaimingOneItem(['Q9831083', 'Q9833083', 'Q9835083', 'Q9835084']);

    expect(report.merged).toEqual([expect.objectContaining({ qid: 'Q9831083', survivorId: CHARTRES, foldedId: CHARTRES_WORSHIP })]);
    expect(report.refused).toEqual([]);
    expect(await linesOn(CHARTRES)).toEqual([CHARTRES]);
    expect(await linesOn(SERIAL)).toHaveLength(2);
    expect(await linesOn(SERIAL)).not.toContain(SERIAL);
    // The survivor keeps its coordinate, and the folded church keeps its own.
    expect(await coordinates([CHARTRES, CHARTRES_WORSHIP])).toEqual([[1.4878, 48.4477], [1.4876, 48.4479]]);
  });

  it('gives both places back their own records on an undo, the site its line', async () => {
    const report = await joinPlacesClaimingOneItem(['Q9831083']);
    const curator = await pool.query<{ id: number }>(
      `INSERT INTO users (uuid, display_name, role) VALUES ($1, 'A curator', 'curator') RETURNING id`, [CURATOR],
    );

    await undoMerge(report.merged[0].mergeId, curator.rows[0].id);

    expect(await linesOn(CHARTRES)).toEqual([CHARTRES]);
    const records = await pool.query<{ experience_id: number }>(
      'SELECT experience_id FROM source_records WHERE experience_id = ANY($1::int[]) AND kind_id IS NOT NULL ORDER BY experience_id',
      [[CHARTRES, CHARTRES_WORSHIP]],
    );
    expect(records.rows.map(row => row.experience_id)).toEqual([CHARTRES, CHARTRES_WORSHIP]);
  });
});
