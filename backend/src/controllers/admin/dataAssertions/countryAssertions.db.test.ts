import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { pool } from '../../../db/index.js';
import { MEMBERSHIPS } from '../../../db/membership.js';
import { assignRegionsForExperiences } from '../../../services/sync/regionAssignmentService.js';
import { countryAssertions } from './countryAssertions.js';

/**
 * A place listed in a country none of its sources names (#2135, ADR-0251),
 * against PostgreSQL. The fixture is a base-layer world view of its own, each
 * leaf under its country's region and carrying the attribution GADM's loader
 * writes for it under GADM's point of view: Nakhchivan in Azerbaijan north of
 * the Aras and East Azerbaijan in Iran south of it, and Zambia's Southern and
 * Zimbabwe's Matabeleland North on the Zambezi. The Armenian Monastic Ensembles of Iran (UNESCO: Iran) hold the
 * Saint Stepanos Monastery in Iran and its Chupan and Darresham chapels, whose
 * pins lie inside GADM's Nakhchivan, as on the development catalogue on
 * 2026-12-09; Darresham's record waits for a curator, and UNESCO's own point
 * of the site lies in Nakhchivan too. Victoria Falls (UNESCO: Zambia and Zimbabwe) stands on the
 * Zambian bank. The Monastery of Saint Nicholas of the Cats (its item: Cyprus)
 * stands in Akrotiri, a leaf with no attribution yet, as before
 * `npm run db:gadm-attributions` has run. Kourion (its item: Cyprus) is drawn by
 * its outline, most of it in Episkopi, the British base's, and the rest in
 * Limassol, Cyprus's.
 * A site of no pin whose UNESCO point lies in Nakhchivan is placed there by a
 * curator's hand in another view as well. The places are 9270–9277, the divisions' GADM row ids 927000 on; all are
 * deleted before and after.
 */

const assertion = countryAssertions[0];
const VIEW = 'Country check fixture (#2135)';
const UID_FROM = 927000;
const PLACE = { ensembles: 9270, saintStepanos: 9271, chupan: 9272, darresham: 9273, victoriaFalls: 9274, saintNicholas: 9275, handPlaced: 9276,
  kourion: 9277,
} as const;
const PLACES: number[] = Object.values(PLACE);
let view = 0;
let uid = UID_FROM;

async function clear(): Promise<void> {
  await pool.query('DELETE FROM experiences WHERE id = ANY($1::int[])', [PLACES]);
  await pool.query('DELETE FROM regions WHERE world_view_id IN (SELECT id FROM world_views WHERE name = $1)', [VIEW]);
  await pool.query('DELETE FROM world_views WHERE name = $1', [VIEW]);
  await pool.query('DELETE FROM administrative_divisions WHERE gadm_uid BETWEEN $1 AND $2', [UID_FROM, UID_FROM + 99]);
}

/**
 * A country's region and one province under it, a leaf of the view whose box is the province's,
 * made of a division of its own and read as the country of `key` under GADM's point of view; a leaf
 * of no key carries no attribution.
 */
async function province(root: number, country: string, key: string | null, name: string, box: [number, number, number, number]): Promise<void> {
  const top = (await pool.query<{ id: number }>(
    'INSERT INTO regions (world_view_id, name, parent_region_id) VALUES ($1, $2, $3) RETURNING id', [view, country, root],
  )).rows[0].id;
  const division = (await pool.query<{ id: number }>(
    'INSERT INTO administrative_divisions (name, gadm_uid) VALUES ($1, $2) RETURNING id', [name, uid++],
  )).rows[0].id;
  const region = (await pool.query<{ id: number }>(
    'INSERT INTO regions (world_view_id, name, parent_region_id, is_leaf) VALUES ($1, $2, $3, true) RETURNING id', [view, name, top],
  )).rows[0].id;
  await pool.query('INSERT INTO region_members (region_id, division_id) VALUES ($1, $2)', [region, division]);
  await pool.query('UPDATE regions SET geom = ST_Multi(ST_MakeEnvelope($2, $3, $4, $5, 4326)) WHERE id = $1', [region, ...box]);
  if (key) {
    await pool.query(
      `INSERT INTO attributions (pov_id, region_id, country_id)
       SELECT p.id, $1, c.id FROM points_of_view p, countries c WHERE p.key = 'gadm' AND c.key = $2`, [region, key],
    );
  }
}

async function place(id: number, name: string, lon: number | null, lat: number | null): Promise<void> {
  await pool.query(
    `INSERT INTO experiences (id, name, location)
     VALUES ($1, $2, CASE WHEN $3::float8 IS NULL THEN NULL ELSE ST_SetSRID(ST_MakePoint($3, $4), 4326) END)`,
    [id, name, lon, lat],
  );
}

/** The site's World Heritage record, read and published, naming the states parties the list names, by the registry's keys. */
async function inscribed(id: number, keys: string[]): Promise<void> {
  await pool.query(
    `INSERT INTO ${MEMBERSHIPS} (experience_id, kind_id, source_id, external_id, curation_state, published_at, reported_countries)
     SELECT $1, s.kind_id, s.id, $2, 'auto', NOW(), (SELECT array_agg(c.id ORDER BY c.id) FROM countries c WHERE c.key = ANY($3::text[]))
       FROM experience_sources s WHERE s.name = 'UNESCO World Heritage Sites'`,
    [id, String(id), keys],
  );
}

/** The fixture's rows of the check, by place. */
async function rowsOf(): Promise<Array<Record<string, unknown>>> {
  return (await pool.query(assertion.sql)).rows.filter(row => PLACES.includes(Number(row.experience_id)));
}

beforeAll(async () => {
  await clear();
  view = (await pool.query<{ id: number }>(
    `INSERT INTO world_views (name, is_default, source_type) VALUES ($1, false, 'base_layer') RETURNING id`, [VIEW],
  )).rows[0].id;
  const root = (await pool.query<{ id: number }>(
    'INSERT INTO regions (world_view_id, name, parent_region_id) VALUES ($1, $2, NULL) RETURNING id', [view, 'World'],
  )).rows[0].id;
  await province(root, 'Azerbaijan', 'AZ', 'Nakhchivan', [45.3, 38.97, 45.6, 39.10]);
  await province(root, 'Iran', 'IR', 'East Azerbaijan', [45.3, 38.80, 45.6, 38.97]);
  await province(root, 'Zambia', 'ZM', 'Southern', [25.0, -17.9285, 26.5, -16.5]);
  await province(root, 'Zimbabwe', 'ZW', 'Matabeleland North', [25.0, -19.0, 26.5, -17.9285]);
  await province(root, 'Akrotiri and Dhekelia', null, 'Akrotiri', [32.85, 34.55, 33.05, 34.60]);
  await province(root, 'United Kingdom', 'GB', 'Episkopi', [32.85, 34.60, 32.8864, 34.70]);
  await province(root, 'Cyprus', 'CY', 'Limassol', [32.8864, 34.60, 33.05, 34.70]);

  // A serial site with no pin of its own, shown by its three parts.
  await place(PLACE.ensembles, 'Armenian Monastic Ensembles of Iran', null, null);
  await pool.query(`UPDATE experiences SET shape = 'none' WHERE id = $1`, [PLACE.ensembles]);
  await inscribed(PLACE.ensembles, ['IR']);
  await place(PLACE.saintStepanos, 'Saint Stepanos Monastery', 45.47, 38.95);
  await place(PLACE.chupan, 'Chupan Chapel', 45.48, 38.975);
  await place(PLACE.darresham, 'Darresham Chapel', 45.49, 38.976);
  await pool.query(
    `INSERT INTO source_records (experience_id, whole_id, source_id, external_id, admission, curation_state)
     SELECT part, $1::int, s.id, $1::int || '-00' || n, 'admitted', CASE WHEN part = $3 THEN 'pending' ELSE 'auto' END
       FROM unnest($2::int[]) WITH ORDINALITY AS u(part, n)
       JOIN experience_sources s ON s.name = 'World Heritage components'`,
    [PLACE.ensembles, [PLACE.saintStepanos, PLACE.chupan, PLACE.darresham], PLACE.darresham],
  );
  // UNESCO's own point of the site, in Nakhchivan beside the chapels.
  await pool.query(
    `UPDATE ${MEMBERSHIPS} SET reported_location = ST_SetSRID(ST_MakePoint(45.485, 38.98), 4326)
      WHERE experience_id = $1 AND kind_id IS NOT NULL`,
    [PLACE.ensembles],
  );

  await place(PLACE.victoriaFalls, 'Mosi-oa-Tunya / Victoria Falls', 25.857, -17.9278);
  await inscribed(PLACE.victoriaFalls, ['ZM', 'ZW']);
  await place(PLACE.saintNicholas, 'Monastery of Saint Nicholas of the Cats', 32.95, 34.58);
  await inscribed(PLACE.saintNicholas, ['CY']);
  // Kourion's outline: four fifths in Episkopi, a fifth in Limassol; its coordinate inside it.
  await place(PLACE.kourion, 'Kourion', 32.879, 34.665);
  await inscribed(PLACE.kourion, ['CY']);
  await pool.query(
    `INSERT INTO record_geometries (record_id, experience_id, role, geom, object_refs, door, read_at)
     SELECT r.id, r.experience_id, 'outline', ST_Multi(ST_MakeEnvelope(32.8764, 34.66, 32.8889, 34.67, 4326)), '{way/1}', 'local', NOW()
       FROM ${MEMBERSHIPS} r WHERE r.experience_id = $1 AND r.kind_id IS NOT NULL`,
    [PLACE.kourion],
  );

  await place(PLACE.handPlaced, 'Border fixture placed by hand', null, null);
  await pool.query(`UPDATE experiences SET shape = 'none' WHERE id = $1`, [PLACE.handPlaced]);
  await inscribed(PLACE.handPlaced, ['IR']);
  await pool.query(
    `UPDATE ${MEMBERSHIPS} SET reported_location = ST_SetSRID(ST_MakePoint(45.40, 39.05), 4326)
      WHERE experience_id = $1 AND kind_id IS NOT NULL`,
    [PLACE.handPlaced],
  );

  await assignRegionsForExperiences(PLACES, view);
  // A curator's hand placement in another view names Nakhchivan here.
  await pool.query(
    `INSERT INTO experience_shape_regions (experience_id, region_id, basis)
     SELECT $1, r.id, 'named' FROM regions r WHERE r.world_view_id = $2 AND r.name = 'Nakhchivan'`,
    [PLACE.handPlaced, view],
  );
  await pool.query('SELECT refresh_place_regions(ARRAY[$1::int])', [PLACE.handPlaced]);
});

afterAll(async () => {
  await clear();
  await pool.end();
});

describe('a place listed in a country none of its sources names (#2135)', () => {
  it('lists a site whose parts stand in a country its sources leave out, and says which parts', async () => {
    // The step's own check: the site is listed in both, by its parts.
    const listed = await pool.query<{ name: string }>(
      `SELECT r.name FROM experience_regions er JOIN regions r ON r.id = er.region_id AND r.is_leaf AND r.world_view_id = $2
        WHERE er.experience_id = $1 AND er.listing = 'offered' ORDER BY r.name`, [PLACE.ensembles, view],
    );
    expect(listed.rows.map(row => row.name)).toEqual(['East Azerbaijan', 'Nakhchivan']);

    const rows = await rowsOf();
    expect(rows).toEqual([expect.objectContaining({ experience_id: PLACE.ensembles, country: 'AZ' })]);
    // Darresham's record waits for a curator, so no reader is shown it; UNESCO's point is not
    // what lists the site there either, since a part a reader is shown does.
    expect(assertion.describe(rows[0])).toBe(
      'Armenian Monastic Ensembles of Iran: listed in Azerbaijan (Nakhchivan) by its part Chupan Chapel, '
      + 'while its sources name Iran (experience 9270)',
    );
  });

  it('lists nothing of a place in every country its sources name, as Victoria Falls in Zambia and Zimbabwe', async () => {
    const listed = await pool.query<{ name: string }>(
      `SELECT r.name FROM experience_regions er JOIN regions r ON r.id = er.region_id AND r.is_leaf AND r.world_view_id = $2
        WHERE er.experience_id = $1 AND er.listing = 'offered' ORDER BY r.name`, [PLACE.victoriaFalls, view],
    );
    expect(listed.rows.map(row => row.name)).toEqual(['Matabeleland North', 'Southern']);
    expect((await rowsOf()).filter(row => Number(row.experience_id) === PLACE.victoriaFalls)).toEqual([]);
  });

  it('lists nothing by a source\'s point where a curator\'s hand places the place in the view', async () => {
    const listed = await pool.query<{ name: string }>(
      `SELECT r.name FROM experience_regions er JOIN regions r ON r.id = er.region_id AND r.is_leaf AND r.world_view_id = $2
        WHERE er.experience_id = $1 AND er.listing = 'offered' ORDER BY r.name`, [PLACE.handPlaced, view],
    );
    expect(listed.rows.map(row => row.name)).toEqual(['Nakhchivan']);
    expect((await rowsOf()).filter(row => Number(row.experience_id) === PLACE.handPlaced)).toEqual([]);
  });

  it('lists nothing of a place whose leaves have no country yet, as a monastery in an Akrotiri with no attribution', async () => {
    const listed = await pool.query<{ name: string }>(
      `SELECT r.name FROM experience_regions er JOIN regions r ON r.id = er.region_id AND r.is_leaf AND r.world_view_id = $2
        WHERE er.experience_id = $1 AND er.listing = 'offered' ORDER BY r.name`, [PLACE.saintNicholas, view],
    );
    expect(listed.rows.map(row => row.name)).toEqual(['Akrotiri']);
    expect((await rowsOf()).filter(row => Number(row.experience_id) === PLACE.saintNicholas)).toEqual([]);
  });

  it('lists nothing of a place by the largest share of its outline, as Kourion in the British base', async () => {
    const listed = await pool.query<{ name: string; basis: string }>(
      `SELECT r.name, esr.basis FROM experience_regions er
         JOIN regions r ON r.id = er.region_id AND r.is_leaf AND r.world_view_id = $2
         JOIN experience_shape_regions esr ON esr.experience_id = er.experience_id AND esr.region_id = r.id
        WHERE er.experience_id = $1 AND er.listing = 'offered' ORDER BY r.name`, [PLACE.kourion, view],
    );
    // Placement puts it in both by its outline; the United Kingdom holds the most of it, so it is where it is.
    expect(listed.rows).toEqual([{ name: 'Episkopi', basis: 'area' }, { name: 'Limassol', basis: 'area' }]);
    expect((await rowsOf()).filter(row => Number(row.experience_id) === PLACE.kourion)).toEqual([]);
  });
});
