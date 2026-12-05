import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { pool } from '../../db/index.js';
import { writeHeldHistory } from './heldHistory.js';
import type { HeritageReading } from './heritageWrites.js';
import { setListed } from '../../testSupport/listings.js';

/**
 * A World Heritage Site the catalogue holds as former, with no history after
 * migration 269 emptied the three tables, gets its history from the run
 * (#2648), executed against PostgreSQL: its listing and its stay are written,
 * and the membership derived from the ended listing stays former. The fixture
 * is Liverpool – Maritime Mercantile City under a reference of its own, deleted
 * before and after.
 */

const PLACE = 9648;
const SITE = '99648';

const day = (year: number, month: number | null = null, dayOf: number | null = null) => ({
  year, month, day: dayOf, span: null, circa: false, property: null, statement: null,
});

const liverpool: HeritageReading = {
  criteria: ['(ii)', '(iii)', '(iv)'], areaHa: 136,
  listing: { from: day(2004), ended: true, until: day(2021, 7, 21), ending: 'delisted' },
  openStay: null,
  stated: [{ from: day(2012), ended: false, until: null }],
  // A site struck off the List: the dataset no longer holds it.
  statesParties: null,
};

let recordId = 0;

beforeEach(async () => {
  await pool.query('DELETE FROM experiences WHERE id = $1', [PLACE]);
  await pool.query(
    `INSERT INTO experiences (id, source_id, external_id, name, location)
     VALUES ($1, 1, $2, 'Liverpool – Maritime Mercantile City (fixture)', ST_SetSRID(ST_MakePoint(-2.99, 53.4), 4326))`,
    [PLACE, SITE],
  );
  recordId = (await pool.query<{ id: number }>(
    `INSERT INTO source_records (experience_id, kind_id, source_id, external_id)
     VALUES ($1, 1, 1, $2) RETURNING id`,
    [PLACE, SITE],
  )).rows[0].id;
  // Held as former with no dates, as migration 272 leaves it: one delisting, its day not known.
  await setListed([recordId], 'former', 'delisted');
});

afterAll(async () => {
  await pool.query('DELETE FROM experiences WHERE id = $1', [PLACE]);
  await pool.end();
});

describe('the history of a site held as former', () => {
  it('writes its listing and its stay, and the membership stays former', async () => {
    await writeHeldHistory({ recordId, experienceId: PLACE }, liverpool);

    const listings = await pool.query('SELECT from_year, ended, until_year, until_month, until_day, ending FROM record_listings WHERE record_id = $1', [recordId]);
    expect(listings.rows).toEqual([{ from_year: 2004, ended: true, until_year: 2021, until_month: 7, until_day: 21, ending: 'delisted' }]);
    const stays = await pool.query('SELECT from_year, ended, until_year FROM record_danger_periods WHERE record_id = $1', [recordId]);
    expect(stays.rows).toEqual([{ from_year: 2012, ended: true, until_year: 2021 }]);
    const inscription = await pool.query('SELECT criteria, area_ha::float8 AS area_ha FROM record_heritage_inscriptions WHERE record_id = $1', [recordId]);
    expect(inscription.rows).toEqual([{ criteria: ['(ii)', '(iii)', '(iv)'], area_ha: 136 }]);
    const record = await pool.query('SELECT source_membership FROM source_records WHERE id = $1', [recordId]);
    expect(record.rows[0].source_membership).toBe('former');
  });

  it('writes nothing new the second time: the history is the record\'s now', async () => {
    await writeHeldHistory({ recordId, experienceId: PLACE }, liverpool);
    const { changeSet } = await writeHeldHistory({ recordId, experienceId: PLACE }, liverpool);
    expect(changeSet.changedFields).toEqual([]);
    expect(changeSet.heldFields).toEqual([]);
  });
});
