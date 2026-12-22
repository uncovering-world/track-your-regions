import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { pool } from '../../../db/index.js';
import { heritageAreaAssertions } from './heritageAreaAssertions.js';

/**
 * The check of a World Heritage site's areas (#2811), against PostgreSQL, on
 * real sites with the figures UNESCO's dataset and Wikidata gave them on
 * 2026-12-22. Ids are the fixture's own, deleted before and after.
 */

const FIRST = 96200;
const LAST = 96299;
const [check] = heritageAreaAssertions;

let next = FIRST;

/** A component of a site: its area, or null for none given, and whether the list still gives it. */
interface Component { ha: number | null; name?: string; gone?: boolean }

const clear = () => pool.query('DELETE FROM experiences WHERE id BETWEEN $1 AND $2', [FIRST, LAST]);

async function place(name: string): Promise<number> {
  next += 1;
  await pool.query('INSERT INTO experiences (id, name, location) VALUES ($1, $2, ST_SetSRID(ST_MakePoint(50, -15), 4326))', [next, name]);
  return next;
}

async function area(recordId: number, ha: number | null): Promise<void> {
  if (ha !== null) await pool.query('INSERT INTO record_heritage_inscriptions (record_id, area_ha) VALUES ($1, $2)', [recordId, ha]);
}

/**
 * The site `number` of the List as a run leaves it: inscribed with `ha`, and
 * its components, a part each, or itself where the list gives one line.
 */
async function site(number: string, name: string, ha: number | null, components: readonly Component[]): Promise<number> {
  const id = await place(name);
  const own = await pool.query<{ id: number }>(
    `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at)
     SELECT $1, s.kind_id, s.id, $2, 'auto', NOW() FROM experience_sources s WHERE s.id = 1 RETURNING id`, [id, number]);
  await area(own.rows[0].id, ha);
  for (const [index, component] of components.entries()) {
    const holder = components.length === 1 ? id : await place(component.name ?? `${name}, part ${index + 1}`);
    const line = await pool.query<{ id: number }>(
      `INSERT INTO source_records (experience_id, whole_id, source_id, external_id, reported_name, missing_since)
       VALUES ($1, $2, 10, $3, $4, CASE WHEN $5 THEN NOW() END) RETURNING id`,
      [holder, id, `${number}-${String(index + 1).padStart(3, '0')}`, component.name ?? null, component.gone ?? false]);
    await area(line.rows[0].id, component.ha);
  }
  return id;
}

const all = (...areas: Array<number | null>): Component[] => areas.map((ha) => ({ ha }));

/** What the check says of the fixture's sites, in its order. */
async function said(): Promise<string[]> {
  const { rows } = await pool.query<Record<string, unknown>>(check.sql);
  return rows.filter((row) => Number(row.experience_id) >= FIRST && Number(row.experience_id) <= LAST)
    .map((row) => check.describe(row));
}

beforeEach(async () => {
  next = FIRST;
  await clear();
});

afterAll(async () => {
  await clear();
  await pool.end();
});

describe("a World Heritage site whose parts' areas do not fit the property's", () => {
  it('is listed by its cause: a part over the property, a copy of it, a sum that is off, and no property area', async () => {
    const gaudi = await site('320', 'Works of Antoni Gaudí', null, all(10.79, 0.17, 0.2, 0.12, 0.19, 0.46, 0.22));
    const forests = await site('1257', 'Rainforests of the Atsinanana', 479660.7, all(
      59751.8, 212888.9, 212888.9, 212888.9, 212888.9, 212888.9, 212888.9, 69898.5, 40500, 40500, 40500, 32074.5, 64547));
    const lenggong = await site('1396', 'Archaeological Heritage of the Lenggong Valley', 398.64, [
      { ha: 281.06 }, { ha: 6.18 }, { ha: 108.25 }, { ha: 398.64, name: 'Bukit Gua Harimau' }]);
    const oaxaca = await site('415', 'Historic Centre of Oaxaca and Archaeological Site of Monte Albán', 4375, [
      { ha: 375 }, { ha: 400000, name: 'Archaeological Site of Monte Alban' }]);

    expect(await said()).toEqual([
      'Historic Centre of Oaxaca and Archaeological Site of Monte Albán: its part Archaeological Site of Monte Alban is given '
        + `400,000 ha, more than the property's 4,375 ha (experience ${oaxaca})`,
      `Archaeological Heritage of the Lenggong Valley: its part Bukit Gua Harimau is given the whole property's 398.6 ha (experience ${lenggong})`,
      `Rainforests of the Atsinanana: its parts add up to 1,625,105.2 ha, and the property is given 479,660.7 ha (experience ${forests})`,
      `Works of Antoni Gaudí: its parts are given areas, and the property none to compare them with (experience ${gaudi})`,
    ]);
  });

  it('is not one whose largest part is nearly all of it: the Rideau Canal, with its forts the rest', async () => {
    await site('1221', 'Rideau Canal', 21454.81, all(21427.07, 23.9, 3.1, 0.25, 0.32, null));
    expect(await said()).toEqual([]);
  });

  it('is not a site of one part, whose area is the property\'s by nature: Shulgan-Tash', async () => {
    await site('1743', 'Rock Paintings of Shulgan-Tash Cave', 288.5, all(288.5));
    expect(await said()).toEqual([]);
  });

  it('is not one whose parts are given no area: Saint Petersburg', async () => {
    await site('540', 'Historic Centre of Saint Petersburg and Related Groups of Monuments', 3934.1, all(null, null, null));
    // One whose property has no area either: nothing was given, so nothing is unfit.
    await site('541', 'A site given no area at all', null, all(null, null));
    expect(await said()).toEqual([]);
  });

  it('is short only once every part has an area: Cilento', async () => {
    const cilento = await site('842', 'Cilento and Vallo di Diano National Park', 159109.73, all(1371, 111.29, 126.41));
    await site('843', 'Cilento with a part given no area', 159109.73, all(1371, 111.29, null));
    expect(await said()).toEqual([`Cilento and Vallo di Diano National Park: its parts add up to 1,608.7 ha, and the property is given 159,109.7 ha (experience ${cilento})`]);
  });

  it('is over whatever share of its parts has an area: the Nord-Pas de Calais Mining Basin', async () => {
    // 106 of its 108 parts add up to 5,269.08 ha; two stand for them here.
    await site('1360', 'Nord-Pas de Calais Mining Basin', 3943, all(2600, 2669.08, null));
    expect(await said()).toEqual([expect.stringContaining('add up to 5,269.1 ha')]);
  });

  it('is read of the parts the list still gives', async () => {
    await site('415', 'Oaxaca once the list drops the part', 4375, [{ ha: 375 }, { ha: 4000 }, { ha: 400000, gone: true }]);
    expect(await said()).toEqual([]);
  });
});
