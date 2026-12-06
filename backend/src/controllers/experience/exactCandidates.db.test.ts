import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { pool } from '../../db/index.js';
import { claimedSql } from '../../db/claims.js';
import { acceptExactCandidates } from './exactCandidates.js';

/**
 * The catalogue accepts an exact component candidate nothing contradicts
 * (#1839, ADR-0141), against PostgreSQL. The fixture is three tombs of the
 * Mozu-Furuichi Kofun Group as the finder left them on 2026-10-22: the
 * Nagatsuka Kofun with one candidate of its own name 7 m off, and two points
 * whose exact candidates something contradicts. The site holds the Daisen
 * Kofun too, which nothing is proposed for, and each tomb is a part of the
 * site, as the run parts a site of several points: what an accepted item gives
 * a tomb lands on its part's row (ADR-0156 decision 3), since a point holds no
 * picture of its own (#2117).
 */

const SITE = 9839;
const NAGATSUKA = 'Q98391';
const OTHER = 'Q98392';
const PICTURE = 'http://commons.wikimedia.org/wiki/Special:FilePath/Nagatsuka%20Kofun.jpg';

let membershipId = 0;

async function clear(): Promise<void> {
  await pool.query('DELETE FROM experiences WHERE id IN (SELECT part_id FROM experience_parts WHERE whole_id = $1)', [SITE]);
  await pool.query('DELETE FROM experience_curation_log WHERE experience_id = $1', [SITE]);
  await pool.query('DELETE FROM experiences WHERE id = $1', [SITE]);
}

async function point(ref: string, name: string, lon: number): Promise<number> {
  const row = await pool.query<{ id: number }>(
    `INSERT INTO experience_locations (experience_id, name, external_ref, location, curation_state)
     VALUES ($1, $2, $3, ST_SetSRID(ST_MakePoint($4, 34.56), 4326), 'auto') RETURNING id`,
    [SITE, name, ref, lon],
  );
  await pool.query(
    'INSERT INTO experience_location_placements (location_id, membership_id) VALUES ($1, $2)', [row.rows[0].id, membershipId],
  );
  return row.rows[0].id;
}

/** The site's tombs made its parts, as the run leaves them, each with its record in the site. */
async function parted(): Promise<void> {
  await pool.query('SELECT part_site_components($1, $2)', [SITE, membershipId]);
}

/** A candidate for the tomb of the point `locationId`, on its record in the site. */
async function proposal(locationId: number, item: string, label: string, exact: boolean): Promise<number> {
  return (await pool.query<{ id: number }>(
    `INSERT INTO experience_component_item_proposals
            (record_id, wikidata_item, item_label, distance_m, name_similarity, exact, basis)
     SELECT rec.id, $2, $3, 7, $4, $5, 'near'
       FROM experience_locations el
       JOIN source_records rec ON rec.experience_id = el.experience_id AND rec.source_id = 10 AND rec.whole_id = $6
      WHERE el.id = $1 RETURNING id`,
    [locationId, item, label, exact ? 1 : 0.5, exact, SITE],
  )).rows[0].id;
}

/** A tomb's item and the claim on it, off its record, and its part's picture. */
const pointOf = async (id: number) => (await pool.query<{ item: string | null; image: string | null; claimed: boolean }>(
  `SELECT rec.wikidata_items[1] AS item, part.image_url AS image, ${claimedSql('rec', 'wikidata_items')} AS claimed
     FROM experience_locations el JOIN experiences part ON part.id = el.experience_id
     JOIN source_records rec ON rec.experience_id = part.id AND rec.source_id = 10 AND rec.whole_id = $2
    WHERE el.id = $1`, [id, SITE],
)).rows[0];

/** The pass over the site. */
const accept = (options: Parameters<typeof acceptExactCandidates>[1]) => acceptExactCandidates(SITE, options);

/** No call to Wikidata: the item's picture and description as a read would give them. */
const readContents = async (items: readonly string[]) => new Map(items.map(item => [
  item, {
    imageUrl: item === NAGATSUKA ? PICTURE : null,
    credit: item === NAGATSUKA ? { author: 'A photographer', license: 'CC BY-SA 4.0', licenseUrl: null, detailsUrl: null } : null,
    description: 'Kofun in Sakai, Japan',
    articleUrl: null,
  },
]));

beforeEach(async () => {
  await clear();
  await pool.query(
    `INSERT INTO experiences (id, source_id, external_id, name, location)
     VALUES ($1, 1, '9839', 'Mozu-Furuichi fixture', ST_SetSRID(ST_MakePoint(135.48, 34.56), 4326))`,
    [SITE],
  );
  membershipId = (await pool.query<{ id: number }>(
    `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at)
     SELECT $1, s.kind_id, s.id, '9839', 'auto', NOW() FROM experience_sources s WHERE s.id = 1 RETURNING id`,
    [SITE],
  )).rows[0].id;
  await point('1593-001', 'Daisen Kofun', 135.47);
});

afterAll(async () => {
  await clear();
  await pool.end();
});

describe("the catalogue's own answer to an exact candidate", () => {
  it("records the item on its component's record, with what it gives, and names no curator in the history", async () => {
    const nagatsuka = await point('1593-030', 'Nagatsuka Kofun', 135.48);
    await parted();
    const id = await proposal(nagatsuka, NAGATSUKA, 'Nagatsuka Kofun', true);

    expect(await accept({ readContents })).toEqual({ accepted: 1, sites: 1, leftForNextPass: 0 });
    expect(await pointOf(nagatsuka)).toEqual({ item: NAGATSUKA, image: PICTURE, claimed: true });
    const answer = (await pool.query(
      'SELECT answer, answered_by, answered_by_catalogue FROM experience_component_item_proposals WHERE id = $1', [id],
    )).rows[0];
    expect(answer).toEqual({ answer: 'accepted', answered_by: null, answered_by_catalogue: true });
    const log = (await pool.query<{ curator_id: number | null; catalogue: string }>(
      `SELECT curator_id, details ->> 'catalogue' AS catalogue FROM experience_curation_log
        WHERE experience_id = $1 AND action = 'component_items_answered'`, [SITE],
    )).rows;
    expect(log).toEqual([{ curator_id: null, catalogue: 'exact' }]);
  });

  it('leaves a component with two exact candidates, and an item proposed for two components, to a curator', async () => {
    const twice = await point('1593-031', 'Twin Kofun', 135.481);
    const shared = await point('1593-032', 'Shared Kofun', 135.482);
    await parted();
    await proposal(twice, NAGATSUKA, 'Twin Kofun', true);
    await proposal(twice, OTHER, 'Twin Kofun', true);
    await proposal(shared, NAGATSUKA, 'Shared Kofun', true);

    expect(await accept({ readContents })).toEqual({ accepted: 0, sites: 0, leftForNextPass: 0 });
  });

  it('leaves a candidate a register disagrees with, one taken back, and a partial name', async () => {
    const disagreed = await point('1593-033', 'Register Kofun', 135.483);
    const takenBack = await point('1593-034', 'Taken Kofun', 135.484);
    const partial = await point('1593-035', 'Partial Kofun', 135.485);
    await parted();
    const one = await proposal(disagreed, NAGATSUKA, 'Register Kofun', true);
    await pool.query('UPDATE experience_component_item_proposals SET register_disagrees = true WHERE id = $1', [one]);
    const two = await proposal(takenBack, OTHER, 'Taken Kofun', true);
    await pool.query('UPDATE experience_component_item_proposals SET taken_back_at = NOW() WHERE id = $1', [two]);
    await proposal(partial, 'Q98393', 'Partial Kofun Group', false);

    expect(await accept({ readContents })).toEqual({ accepted: 0, sites: 0, leftForNextPass: 0 });
  });

  it('leaves a site whose items could not be read for the next pass, rather than accept it without its picture', async () => {
    const nagatsuka = await point('1593-030', 'Nagatsuka Kofun', 135.48);
    await parted();
    await proposal(nagatsuka, NAGATSUKA, 'Nagatsuka Kofun', true);
    const failing = async () => { throw new Error('Wikidata answered 429'); };

    expect(await accept({ readContents: failing })).toEqual({ accepted: 0, sites: 0, leftForNextPass: 1 });
    expect(await pointOf(nagatsuka)).toEqual({ item: null, image: null, claimed: false });
  });

  it('writes no site once the pass is cancelled', async () => {
    const nagatsuka = await point('1593-030', 'Nagatsuka Kofun', 135.48);
    await parted();
    await proposal(nagatsuka, NAGATSUKA, 'Nagatsuka Kofun', true);

    expect(await accept({ readContents, isCancelled: () => true }))
      .toEqual({ accepted: 0, sites: 0, leftForNextPass: 0 });
    expect((await pointOf(nagatsuka)).item).toBeNull();
  });

  it('accepts the rest of a site when one item comes back without its content', async () => {
    const nagatsuka = await point('1593-030', 'Nagatsuka Kofun', 135.48);
    const other = await point('1593-036', 'Other Kofun', 135.486);
    await parted();
    await proposal(nagatsuka, NAGATSUKA, 'Nagatsuka Kofun', true);
    await proposal(other, OTHER, 'Other Kofun', true);
    // The other item's picture had no credit, so the read left it out.
    const partial = async (items: readonly string[]) => new Map([...(await readContents(items))].filter(([item]) => item === NAGATSUKA));

    expect(await accept({ readContents: partial })).toEqual({ accepted: 1, sites: 1, leftForNextPass: 1 });
    expect((await pointOf(nagatsuka)).item).toBe(NAGATSUKA);
    expect((await pointOf(other)).item).toBeNull();
  });
});
