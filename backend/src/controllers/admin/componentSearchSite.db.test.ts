import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { pool } from '../../db/index.js';
import { readComponentSearchSite } from './componentSearchSite.js';

/**
 * Which site a one-site component-item search names, and whether it has a
 * component to read, against PostgreSQL (#3117). The site is 98501, listed as
 * World Heritage number 98501; its one component stands on a place that holds
 * a kind of its own, a place of worship, so the place answers for the record
 * and the finder still reads it for the site.
 */

const SITE = 98501;
const PART = 98502;
const BARE = 98503;

async function clear(): Promise<void> {
  await pool.query('DELETE FROM experiences WHERE id = ANY($1)', [[SITE, PART, BARE]]);
}

async function place(id: number, name: string): Promise<void> {
  await pool.query(
    `INSERT INTO experiences (id, name, location) VALUES ($1, $2, ST_SetSRID(ST_MakePoint(10, 50), 4326))`,
    [id, name],
  );
}

/** The place's record in the kind its source fills. */
async function kindRecord(id: number, sourceId: number, externalId: string): Promise<void> {
  await pool.query(
    `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at)
     SELECT $1, s.kind_id, s.id, $3, 'auto', NOW() FROM experience_sources s WHERE s.id = $2`,
    [id, sourceId, externalId],
  );
}

beforeEach(async () => {
  await clear();
  await place(SITE, 'A fixture site');
  await kindRecord(SITE, 1, String(SITE));
  await place(PART, 'A fixture church');
  await kindRecord(PART, 4, 'Q98502');
  await pool.query(
    `INSERT INTO source_records (experience_id, whole_id, source_id, external_id) VALUES ($1, $2, 10, $3)`,
    [PART, SITE, `${SITE}-001`],
  );
  await place(BARE, 'A fixture site of no components');
  await kindRecord(BARE, 1, String(BARE));
});

afterAll(clear);

describe('the site a one-site component-item search names (#3117)', () => {
  it('finds it by its World Heritage number or its place, with a component held by a part of a kind of its own', async () => {
    const expected = { id: SITE, name: 'A fixture site', hasComponents: true };
    expect(await readComponentSearchSite(1, undefined, String(SITE))).toEqual(expected);
    expect(await readComponentSearchSite(1, SITE, undefined)).toEqual(expected);
  });

  it('says a site has no components where it has no component record', async () => {
    expect(await readComponentSearchSite(1, undefined, String(BARE)))
      .toEqual({ id: BARE, name: 'A fixture site of no components', hasComponents: false });
  });

  it('finds no site for a number the source does not list', async () => {
    expect(await readComponentSearchSite(1, undefined, '98599')).toBeUndefined();
  });
});
