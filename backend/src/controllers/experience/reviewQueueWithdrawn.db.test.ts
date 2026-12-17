import { afterAll, beforeEach, expect, it } from 'vitest';
import { pool } from '../../db/index.js';
import { writeComponentLines } from '../../services/sync/componentLineWriter.js';
import { setListed } from '../../testSupport/listings.js';
import { queryAnsweredWithdrawals, queryWithdrawn } from './reviewQueueContents.js';

/** A serial site whose parts a curator answered: one line judged former, one part judged gone. */
const SITE = 9870;

async function clear(): Promise<void> {
  await pool.query('DELETE FROM experiences WHERE id IN (SELECT part_id FROM experience_parts WHERE whole_id = $1)', [SITE]);
  await pool.query('DELETE FROM experiences WHERE id = $1', [SITE]);
}

const partOf = async (ref: string) => (await pool.query<{ part: number; record: number }>(
  `SELECT rec.experience_id AS part, rec.id AS record FROM source_records rec
    WHERE rec.source_id = 10 AND rec.whole_id = $1 AND rec.external_id = $2`, [SITE, ref],
)).rows[0];

const answered = () => queryAnsweredWithdrawals({
  scopeFilter: 'TRUE', sourceFilter: '', nameFilter: '', logScopeFilter: 'TRUE', params: [0], pageSize: 26, offset: 0,
});

beforeEach(async () => {
  await clear();
  await pool.query(
    `INSERT INTO experiences (id, name, location)
     VALUES ($1, 'Withdrawn answers fixture', ST_SetSRID(ST_MakePoint(22.87, 46.88), 4326))`, [SITE],
  );
  await pool.query(
    `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at)
     SELECT $1, s.kind_id, s.id, '9870', 'auto', NOW() FROM experience_sources s WHERE s.id = 1`, [SITE],
  );
  await writeComponentLines(SITE, [
    { name: 'Former line', ref: '9870-001', lat: 46.8853, lon: 22.8752 },
    { name: 'Gone part', ref: '9870-002', lat: 47.0383, lon: 23.0581 },
    { name: 'Standing part', ref: '9870-003', lat: 46.9, lon: 22.9 },
  ], { sourceId: 1, syncLogId: null });
});

afterAll(async () => {
  await clear();
  await pool.end();
});

it('loads withdrawn-point cards through PostgreSQL when the page has no matching row', async () => {
  const result = await queryWithdrawn({
    scopeFilter: 'TRUE',
    sourceFilter: 'AND TRUE',
    params: [0],
    ids: [0],
  });

  expect(result.rows).toEqual([]);
});

it("lists a site's answered withdrawals under the site, on both axes, and not its standing part (#2728)", async () => {
  const former = await partOf('9870-001');
  const gone = await partOf('9870-002');
  await setListed([former.record], 'former');
  // A curator's word that the part stood and stands no more, from which its gone is derived (ADR-0217).
  await pool.query(
    `INSERT INTO place_periods (experience_id, says, ordinal, ended, source_id, decided_at) VALUES ($1, 'stood', 1, true, 11, NOW())`,
    [gone.part],
  );

  const rows = (await answered()).rows.filter(row => row.id === SITE);
  expect(rows).toHaveLength(1);
  expect(rows[0].answered_points_total).toBe(2);
  expect((rows[0].answered_points as Array<{ externalRef: string }>).map(p => p.externalRef).sort()).toEqual(['9870-001', '9870-002']);
});

it('lists a withdrawn part that holds a kind of its own under the part, not under its site (#2728)', async () => {
  const former = await partOf('9870-001');
  await setListed([former.record], 'former');
  // The part is a place of worship in its own right, so it answers for its own record (ADR-0100 decision 2), as Karnak does.
  await pool.query(
    `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at)
     SELECT $1, s.kind_id, s.id, 'Q987000011', 'auto', NOW() FROM experience_sources s WHERE s.id = 4`,
    [former.part],
  );

  const rows = (await answered()).rows.filter(row => row.id === SITE || row.id === former.part);
  expect(rows.map(row => row.id)).toEqual([former.part]);
  expect((rows[0].answered_points as Array<{ externalRef: string }>).map(p => p.externalRef)).toEqual(['9870-001']);
});

it('lists no site whose parts all stand (#2728)', async () => {
  expect((await answered()).rows.filter(row => row.id === SITE)).toEqual([]);
});
