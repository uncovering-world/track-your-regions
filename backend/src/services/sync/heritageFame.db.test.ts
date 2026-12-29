/**
 * By whose readers a World Heritage Site is counted (#3797), against
 * PostgreSQL. The sites, the items and the classes are the fixture's own,
 * deleted before and after; the names are of real places the rule is for.
 */

import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { pool } from '../../db/index.js';
import { COMPONENT_SOURCE_ID, MEMBERSHIPS } from '../../db/membership.js';
import { heritageKnownBy } from './heritageFame.js';

const SITE = 939800;
const INSIDE = 939801;
const OUTSIDE = 939802;
const BESIDE = 939803;
const PLACES = [SITE, INSIDE, OUTSIDE, BESIDE];
const LISTING = 'Q939800001';
const THING = 'Q939800002';
const NAMESAKE = 'Q939800003';
/** Classes of the fixture's own, each under a real one. */
const CLASSES = { country: ['Q939800091', 'Q6256'], town: ['Q939800092', 'Q486972'], river: ['Q939800093', 'Q4022'] } as const;
const OWN = 'heritage-fame-3797-';
/** The open sea west of Ireland, where no real place stands. */
const [LON, LAT] = [-20, 50];

async function clear(): Promise<void> {
  await pool.query('DELETE FROM whole_leaves WHERE whole_id = ANY($1::int[])', [PLACES]);
  await pool.query('DELETE FROM experiences WHERE id = ANY($1::int[])', [PLACES]);
  await pool.query('DELETE FROM wikidata_claims WHERE starts_with(statement_id, $1)', [OWN]);
  await pool.query('DELETE FROM wikidata_sitelinks WHERE id = ANY($1::text[])', [[LISTING, THING, NAMESAKE]]);
  await pool.query('DELETE FROM wikidata_class_closure WHERE class = ANY($1::text[])', [Object.values(CLASSES).map(([own]) => own)]);
}

const square = (lon: number, lat: number, half: number) =>
  `POLYGON((${lon - half} ${lat - half}, ${lon + half} ${lat - half}, ${lon + half} ${lat + half}, ${lon - half} ${lat + half}, ${lon - half} ${lat - half}))`;

async function place(id: number, source: string, externalId: string, at: { name?: string; east?: number; items?: string[] } = {}): Promise<number> {
  const point = `POINT(${LON + (at.east ?? 0)} ${LAT})`;
  await pool.query('INSERT INTO experiences (id, name, location) VALUES ($1, $2, ST_GeomFromText($3, 4326))', [id, at.name ?? `Place ${id}`, point]);
  const { rows: [record] } = await pool.query<{ id: number }>(
    `INSERT INTO ${MEMBERSHIPS} (experience_id, kind_id, source_id, external_id, wikidata_items, reported_location, curation_state, published_at)
     SELECT $1, s.kind_id, s.id, $3, $4, ST_GeomFromText($5, 4326), 'auto', NOW() FROM experience_sources s WHERE s.name = $2 RETURNING id`,
    [id, source, externalId, at.items ?? null, point],
  );
  return record.id;
}

const site = async (name: string, listed: { hectares?: number; criteria?: string[] } = {}): Promise<number> => {
  const id = await place(SITE, 'UNESCO World Heritage Sites', '998797', { name, items: [LISTING] });
  await pool.query(
    `INSERT INTO record_heritage_inscriptions (record_id, area_ha, criteria) VALUES ($1, $2, $3)
     ON CONFLICT (record_id) DO UPDATE SET area_ha = EXCLUDED.area_ha, criteria = EXCLUDED.criteria`,
    [id, listed.hectares ?? null, listed.criteria ?? ['(ii)', '(iv)']],
  );
  return id;
};

/** A part of the site, `east` degrees from it: its record in the whole, and the leaf a reader is shown. */
const part = async (id: number, east: number): Promise<number> => {
  const point = `POINT(${LON + east} ${LAT})`;
  await pool.query('INSERT INTO experiences (id, name, location) VALUES ($1, $2, ST_GeomFromText($3, 4326))', [id, `Part ${id}`, point]);
  const { rows: [record] } = await pool.query<{ id: number }>(
    `INSERT INTO ${MEMBERSHIPS} (experience_id, source_id, external_id, whole_id, reported_location, curation_state, published_at)
     VALUES ($1, ${COMPONENT_SOURCE_ID}, $2, $3, ST_GeomFromText($4, 4326), 'auto', NOW()) RETURNING id`,
    [id, `998797-${id}`, SITE, point],
  );
  await pool.query('INSERT INTO whole_leaves (whole_id, leaf_id, offered) VALUES ($1, $2, true) ON CONFLICT DO NOTHING', [SITE, id]);
  return record.id;
};

/** The site drawn as a square, `half` degrees either side of its middle. */
const outline = (record: number, half: number) => pool.query(
  `INSERT INTO record_geometries (record_id, experience_id, role, geom, object_refs, door, read_at)
   VALUES ($1, $2, 'outline', ST_Multi(ST_GeomFromText($3, 4326)), '{way/1}', 'local', now())`,
  [record, SITE, square(LON, LAT, half)],
);

let statements = 0;
const claim = (subject: string, property: string, value: string | object) => {
  statements += 1;
  return pool.query(
  'INSERT INTO wikidata_claims (subject, property, statement_id, rank, value_item, value) VALUES ($1, $2, $3, 0, $4, $5)',
  [subject, property, `${OWN}${statements}`, typeof value === 'string' && value.startsWith('Q') ? value : null, JSON.stringify(value)],
  );
};
const stands = (item: string, east = 0) =>
  claim(item, 'P625', { latitude: LAT, longitude: LON + east, globe: 'http://www.wikidata.org/entity/Q2' });
const article = (item: string, title: string) =>
  pool.query("INSERT INTO wikidata_sitelinks (id, site, title) VALUES ($1, 'enwiki', $2)", [item, title]);
const is = async (item: string, kind: keyof typeof CLASSES, people?: number) => {
  const [own, real] = CLASSES[kind];
  await pool.query('INSERT INTO wikidata_class_closure (class, ancestor) VALUES ($1, $1), ($1, $2)', [own, real]);
  await claim(item, 'P31', own);
  if (people !== undefined) await claim(item, 'P1082', { amount: `+${people}` });
};
const knownBy = async (record: number) => (await heritageKnownBy()).get(record) ?? [];

beforeEach(clear);
afterAll(async () => {
  await clear();
  await pool.end();
});

describe('by whose readers a World Heritage Site is counted', () => {
  it('takes the article its name holds, where the site stands and no farther', async () => {
    const id = await site('Fixture-Saint-Michel and its Fixturebay');
    await article(THING, 'Fixture-Saint-Michel');
    await stands(THING, 0.01);
    await article(NAMESAKE, 'Fixturebay');
    await stands(NAMESAKE, 5);
    expect(await knownBy(id)).toEqual([THING]);
  });

  it('looks farther round a site that is large itself', async () => {
    const id = await site('Fixture Canyon National Park', { hectares: 490_000 });
    await article(THING, 'Fixture Canyon');
    await stands(THING, 0.5);
    expect(await knownBy(id)).toEqual([THING]);
  });

  it('takes what Wikidata ties to it by number or as a part, where that has a place on the Earth', async () => {
    const id = await site('Fixture island');
    await claim(THING, 'P757', '998797');
    await stands(THING, 3);
    // The dingo is a part of K'gari, and stands nowhere.
    await claim(LISTING, 'P527', NAMESAKE);
    expect(await knownBy(id)).toEqual([THING]);
    await stands(NAMESAKE, 3);
    expect((await knownBy(id)).sort()).toEqual([THING, NAMESAKE]);
  });

  it('takes no country, no river and no city of many people', async () => {
    const id = await site('Old Town of Fixtureville', { hectares: 50 });
    await article(THING, 'Fixtureville');
    await stands(THING);
    await is(THING, 'town', 160_000);
    expect(await knownBy(id)).toEqual([THING]);
    await claim(THING, 'P1082', { amount: '+900000' });
    expect(await knownBy(id)).toEqual([]);
    // Venice stands whole in its lagoon.
    await pool.query('UPDATE record_heritage_inscriptions SET area_ha = 70000 WHERE record_id = $1', [id]);
    expect(await knownBy(id)).toEqual([THING]);
    await pool.query('UPDATE record_heritage_inscriptions SET area_ha = 50 WHERE record_id = $1', [id]);

    await claim(LISTING, 'P527', NAMESAKE);
    await stands(NAMESAKE);
    expect(await knownBy(id)).toEqual([NAMESAKE]);
    await is(NAMESAKE, 'river');
    expect(await knownBy(id)).toEqual([]);
    await pool.query("DELETE FROM wikidata_claims WHERE subject = $1 AND property = 'P31'", [NAMESAKE]);
    await is(NAMESAKE, 'country');
    expect(await knownBy(id)).toEqual([]);
  });

  it('counts a church by no town it stands in, nor a reserve by the town it is named after', async () => {
    await article(THING, 'Fixtureville');
    await stands(THING);
    await is(THING, 'town', 50_000);
    for (const listed of [{ hectares: 0.5 }, {}, { hectares: 700, criteria: ['(vii)', '(x)'] }]) {
      await pool.query('DELETE FROM experiences WHERE id = $1', [SITE]);
      expect(await knownBy(await site('Fixtureville Cathedral', listed))).toEqual([]);
    }
    await pool.query('DELETE FROM experiences WHERE id = $1', [SITE]);
    expect(await knownBy(await site('Fixtureville Cathedral', { hectares: 14 }))).toEqual([THING]);
  });

  it("takes the catalogue's places inside its outline, and those a reader is refused never", async () => {
    const id = await site('Fixture banks', { hectares: 3000 });
    await outline(id, 0.1);
    const inside = await place(INSIDE, 'Towers', 'Q939801001', { east: 0.05 });
    await place(OUTSIDE, 'Towers', 'Q939802001', { east: 0.2 });
    expect(await knownBy(id)).toEqual(['Q939801001']);
    await pool.query("UPDATE source_records SET admission = 'refused' WHERE id = $1", [inside]);
    expect(await knownBy(id)).toEqual([]);
  });

  it('believes no outline far smaller than the area the List gives', async () => {
    // 0.001 degrees either side are some three hectares.
    const id = await site('Fixture lagoon', { hectares: 70_000 });
    await outline(id, 0.001);
    await place(INSIDE, 'Towers', 'Q939801001', { east: 0.01 });
    await place(OUTSIDE, 'Towers', 'Q939802001', { east: 0.05 });
    expect(await knownBy(id)).toEqual(['Q939801001']);
  });

  it('takes a circle of its area where it has no outline, and none larger than fifteen square kilometres', async () => {
    // 314 hectares are a circle of one kilometre; 0.01 degrees are 715 metres here, 0.05 are 3.6 kilometres.
    const id = await site('Fixture old town', { hectares: 314 });
    await place(INSIDE, 'Towers', 'Q939801001', { east: 0.01 });
    await place(OUTSIDE, 'Towers', 'Q939802001', { east: 0.05 });
    expect(await knownBy(id)).toEqual(['Q939801001']);
    await pool.query('UPDATE record_heritage_inscriptions SET area_ha = 900000 WHERE record_id = $1', [id]);
    expect(await knownBy(id)).toEqual(['Q939801001']);
  });

  it('looks round no site whose area nobody gave', async () => {
    const id = await site('Fixture chapel');
    await place(INSIDE, 'Towers', 'Q939801001', { east: 0.001 });
    expect(await knownBy(id)).toEqual([]);
  });

  it('looks round each part of a site shown by its parts, which share its area, and counts what it finds on the part', async () => {
    const id = await site('Fixture centre', { hectares: 314 });
    const [near, far] = [await part(INSIDE, 0.03), await part(OUTSIDE, 0.05)];
    await place(BESIDE, 'Towers', 'Q939803001', { east: 0.033 });
    expect([await knownBy(near), await knownBy(far), await knownBy(id)]).toEqual([['Q939803001'], [], []]);
    // A route's parts are scattered over a country, and what stands near one is not the route's.
    await pool.query('UPDATE record_heritage_inscriptions SET area_ha = 20000 WHERE record_id = $1', [id]);
    expect(await knownBy(near)).toEqual([]);
  });

  it('looks round the site itself while readers are shown none of its parts', async () => {
    const id = await site('Fixture centre', { hectares: 314 });
    await part(INSIDE, 0.03);
    await pool.query('UPDATE whole_leaves SET offered = false WHERE leaf_id = $1', [INSIDE]);
    await place(BESIDE, 'Towers', 'Q939803001', { east: 0.01 });
    expect(await knownBy(id)).toEqual(['Q939803001']);
  });

  it('counts an item Wikidata ties to the site on the part it stands at, and on the site where it stands at none', async () => {
    const id = await site('Fixture spa towns');
    const [bath, vichy] = [await part(INSIDE, 1), await part(OUTSIDE, 5)];
    await claim(LISTING, 'P527', THING);
    await stands(THING, 1.01);
    await claim(LISTING, 'P527', NAMESAKE);
    await stands(NAMESAKE, 3);
    expect([await knownBy(bath), await knownBy(vichy), await knownBy(id)]).toEqual([[THING], [], [NAMESAKE]]);
  });

  it('counts nothing on a part readers are not shown, nor counts it among the parts', async () => {
    const id = await site('Fixture spa towns');
    const [bath, vichy] = [await part(INSIDE, 1), await part(OUTSIDE, 5)];
    await claim(LISTING, 'P527', THING);
    await stands(THING, 5.01);
    expect(await knownBy(vichy)).toEqual([THING]);
    await pool.query('UPDATE whole_leaves SET offered = false WHERE leaf_id = $1', [OUTSIDE]);
    expect([await knownBy(bath), await knownBy(vichy), await knownBy(id)]).toEqual([[], [], [THING]]);
    // Bath is the only part shown now, so it is the site.
    await pool.query("UPDATE wikidata_claims SET value = jsonb_set(value::jsonb, '{longitude}', to_jsonb($2::float8)) WHERE subject = $1 AND property = 'P625'", [THING, LON + 1]);
    expect([await knownBy(bath), await knownBy(id)]).toEqual([[], [THING]]);
  });

  it('counts an item of several points on the part any of them stands at', async () => {
    const id = await site('Fixture frontiers');
    const [near, far] = [await part(INSIDE, 1), await part(OUTSIDE, 5)];
    await claim(LISTING, 'P527', THING);
    // The point nearest the site stands at no part of it.
    await stands(THING, 0.5);
    await stands(THING, 5.01);
    expect([await knownBy(near), await knownBy(far), await knownBy(id)]).toEqual([[], [THING], []]);
  });

  it('looks round a part that has no record in the site, and counts it on the site', async () => {
    const id = await site('Fixture centre', { hectares: 314 });
    await part(INSIDE, 0.03);
    await part(OUTSIDE, 0.05);
    await pool.query('DELETE FROM source_records WHERE experience_id = $1', [INSIDE]);
    await pool.query('INSERT INTO whole_leaves (whole_id, leaf_id, offered) VALUES ($1, $2, true) ON CONFLICT DO NOTHING', [SITE, INSIDE]);
    await place(BESIDE, 'Towers', 'Q939803001', { east: 0.033 });
    expect(await knownBy(id)).toEqual(['Q939803001']);
  });

  it('counts a part of two sites on its record in the site that is measured', async () => {
    const id = await site('Fixture spa towns');
    const [shared] = [await part(INSIDE, 1), await part(OUTSIDE, 5)];
    // Another whole has the older record of the same place.
    const other = await place(BESIDE, 'Towers', 'Q939803001', { east: 9 });
    const { rows: [older] } = await pool.query<{ id: number }>(
      `INSERT INTO ${MEMBERSHIPS} (id, experience_id, source_id, external_id, whole_id, curation_state, published_at)
       SELECT MIN(r.id) - 1, $1, ${COMPONENT_SOURCE_ID}, '998796-1', $2, 'auto', NOW() FROM ${MEMBERSHIPS} r RETURNING id`, [INSIDE, BESIDE]);
    expect(older.id).toBeLessThan(shared);
    expect(other).toBeGreaterThan(older.id);
    await claim(LISTING, 'P527', THING);
    await stands(THING, 1.01);
    expect([await knownBy(shared), await knownBy(older.id), await knownBy(id)]).toEqual([[THING], [], []]);
  });

  it('takes the only part of a site for the site', async () => {
    const id = await site('Fixture centre with one part');
    const only = await part(INSIDE, 0);
    await claim(LISTING, 'P527', THING);
    await stands(THING, 0.01);
    expect([await knownBy(id), await knownBy(only)]).toEqual([[THING], []]);
  });
});
