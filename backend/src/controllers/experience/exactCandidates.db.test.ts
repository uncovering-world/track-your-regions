import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { pool } from '../../db/index.js';
import { claimedSql } from '../../db/claims.js';
import { acceptExactCandidates } from './exactCandidates.js';

/**
 * The catalogue accepts an exact component candidate nothing contradicts
 * (#1839, ADR-0141), against PostgreSQL. The fixture is three tombs of the
 * Mozu-Furuichi Kofun Group as the finder left them on 2026-10-22: the
 * Nagatsuka Kofun with one candidate of its own name 7 m off, and two lines
 * whose exact candidates something contradicts. The site holds the Daisen
 * Kofun too, which nothing is proposed for, and each tomb is a part of the
 * site with its record in it, as the run parts a site of several lines: the
 * item lands on the record and what it gives on the part's row (ADR-0156
 * decision 3).
 */

const SITE = 9839;
const NAGATSUKA = 'Q98391';
const OTHER = 'Q98392';
const PICTURE = 'http://commons.wikimedia.org/wiki/Special:FilePath/Nagatsuka%20Kofun.jpg';

async function clear(): Promise<void> {
  await pool.query('DELETE FROM experiences WHERE id IN (SELECT part_id FROM experience_parts WHERE whole_id = $1)', [SITE]);
  await pool.query('DELETE FROM experience_curation_log WHERE experience_id = $1', [SITE]);
  await pool.query('DELETE FROM experiences WHERE id = $1', [SITE]);
}

/** A tomb on the site's list under `ref`, as the run leaves it: a part and its record in the site. Answers the record. */
async function line(ref: string, name: string, lon: number): Promise<number> {
  const part = await pool.query<{ id: number }>(
    `INSERT INTO experiences (name, location) VALUES ($1, ST_SetSRID(ST_MakePoint($2, 34.56), 4326)) RETURNING id`,
    [name, lon],
  );
  return (await pool.query<{ id: number }>(
    `INSERT INTO source_records (experience_id, whole_id, source_id, external_id, curation_state, published_at,
                                 reported_name, reported_location)
     VALUES ($1, $2, 10, $3, 'auto', NOW(), $4, ST_SetSRID(ST_MakePoint($5, 34.56), 4326)) RETURNING id`,
    [part.rows[0].id, SITE, ref, name, lon],
  )).rows[0].id;
}

/** A candidate for the tomb of the record `recordId`. */
async function proposal(recordId: number, item: string, label: string, exact: boolean): Promise<number> {
  return (await pool.query<{ id: number }>(
    `INSERT INTO experience_component_item_proposals
            (record_id, wikidata_item, item_label, distance_m, name_similarity, exact, basis)
     VALUES ($1, $2, $3, 7, $4, $5, 'near') RETURNING id`,
    [recordId, item, label, exact ? 1 : 0.5, exact],
  )).rows[0].id;
}

/** A tomb's item and the claim on it, off its record, and its part's picture. */
const lineOf = async (recordId: number) => (await pool.query<{ item: string | null; image: string | null; claimed: boolean }>(
  `SELECT rec.wikidata_items[1] AS item, part.image_url AS image, ${claimedSql('rec', 'wikidata_items')} AS claimed
     FROM source_records rec JOIN experiences part ON part.id = rec.experience_id
    WHERE rec.id = $1`, [recordId],
)).rows[0];

/** The pass over the site. */
const accept = (options: Parameters<typeof acceptExactCandidates>[1]) => acceptExactCandidates(SITE, options);

/** No call to Wikidata: the item's picture and description as a read would give them. */
const readContents = async (items: readonly string[]) => new Map(items.map(item => [
  item, {
    imageUrl: item === NAGATSUKA ? PICTURE : null,
    credit: item === NAGATSUKA ? { author: 'A photographer', license: 'CC BY-SA 4.0', licenseUrl: null, detailsUrl: null } : null,
    description: 'Kofun in Sakai, Japan',
    articleUrl: null, websiteUrl: null,
  },
]));

beforeEach(async () => {
  await clear();
  await pool.query(
    `INSERT INTO experiences (id, name, location)
     VALUES ($1, 'Mozu-Furuichi fixture', ST_SetSRID(ST_MakePoint(135.48, 34.56), 4326))`,
    [SITE],
  );
  await pool.query(
    `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at)
     SELECT $1, s.kind_id, s.id, '9839', 'auto', NOW() FROM experience_sources s WHERE s.id = 1`,
    [SITE],
  );
  await line('1593-001', 'Daisen Kofun', 135.47);
});

afterAll(async () => {
  await clear();
  await pool.end();
});

describe("the catalogue's own answer to an exact candidate", () => {
  it("records the item on its component's record, with what it gives, and names no curator in the history", async () => {
    const nagatsuka = await line('1593-030', 'Nagatsuka Kofun', 135.48);
    const id = await proposal(nagatsuka, NAGATSUKA, 'Nagatsuka Kofun', true);

    expect(await accept({ readContents })).toEqual({ accepted: 1, refused: 0, sites: 1, leftForNextPass: 0 });
    expect(await lineOf(nagatsuka)).toEqual({ item: NAGATSUKA, image: PICTURE, claimed: true });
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

  it('tells the run the part it gave an item, whose outline the run reads next, and none where it accepted nothing (#3293)', async () => {
    const nagatsuka = await line('1593-030', 'Nagatsuka Kofun', 135.48);
    await proposal(nagatsuka, NAGATSUKA, 'Nagatsuka Kofun', true);
    const part = (await pool.query<{ id: number }>('SELECT experience_id AS id FROM source_records WHERE id = $1', [nagatsuka])).rows[0].id;
    const confirmed: number[] = [];
    const onConfirmed = (parts: readonly number[]) => { confirmed.push(...parts); };

    await accept({ readContents, onConfirmed });
    expect(confirmed).toEqual([part]);

    confirmed.length = 0;
    await accept({ readContents, onConfirmed });
    expect(confirmed).toEqual([]);
  });

  it('leaves a component with two exact candidates, and an item proposed for two components, to a curator', async () => {
    const twice = await line('1593-031', 'Twin Kofun', 135.481);
    const shared = await line('1593-032', 'Shared Kofun', 135.482);
    await proposal(twice, NAGATSUKA, 'Twin Kofun', true);
    await proposal(twice, OTHER, 'Twin Kofun', true);
    await proposal(shared, NAGATSUKA, 'Shared Kofun', true);

    expect(await accept({ readContents })).toEqual({ accepted: 0, refused: 0, sites: 0, leftForNextPass: 0 });
  });

  it('leaves a candidate a register disagrees with, one taken back, and a partial name', async () => {
    const disagreed = await line('1593-033', 'Register Kofun', 135.483);
    const takenBack = await line('1593-034', 'Taken Kofun', 135.484);
    const partial = await line('1593-035', 'Partial Kofun', 135.485);
    const one = await proposal(disagreed, NAGATSUKA, 'Register Kofun', true);
    await pool.query('UPDATE experience_component_item_proposals SET register_disagrees = true WHERE id = $1', [one]);
    const two = await proposal(takenBack, OTHER, 'Taken Kofun', true);
    await pool.query('UPDATE experience_component_item_proposals SET taken_back_at = NOW() WHERE id = $1', [two]);
    await proposal(partial, 'Q98393', 'Partial Kofun Group', false);

    expect(await accept({ readContents })).toEqual({ accepted: 0, refused: 0, sites: 0, leftForNextPass: 0 });
  });

  it('leaves a site whose items could not be read for the next pass, rather than accept it without its picture', async () => {
    const nagatsuka = await line('1593-030', 'Nagatsuka Kofun', 135.48);
    await proposal(nagatsuka, NAGATSUKA, 'Nagatsuka Kofun', true);
    const failing = async () => { throw new Error('Wikidata answered 429'); };

    expect(await accept({ readContents: failing })).toEqual({ accepted: 0, refused: 0, sites: 0, leftForNextPass: 1 });
    expect(await lineOf(nagatsuka)).toEqual({ item: null, image: null, claimed: false });
  });

  it('writes no site once the pass is cancelled', async () => {
    const nagatsuka = await line('1593-030', 'Nagatsuka Kofun', 135.48);
    await proposal(nagatsuka, NAGATSUKA, 'Nagatsuka Kofun', true);

    expect(await accept({ readContents, isCancelled: () => true }))
      .toEqual({ accepted: 0, refused: 0, sites: 0, leftForNextPass: 0 });
    expect((await lineOf(nagatsuka)).item).toBeNull();
  });

  it('accepts the rest of a site when one item comes back without its content', async () => {
    const nagatsuka = await line('1593-030', 'Nagatsuka Kofun', 135.48);
    const other = await line('1593-036', 'Other Kofun', 135.486);
    await proposal(nagatsuka, NAGATSUKA, 'Nagatsuka Kofun', true);
    await proposal(other, OTHER, 'Other Kofun', true);
    // The other item's picture had no credit, so the read left it out.
    const partial = async (items: readonly string[]) => new Map([...(await readContents(items))].filter(([item]) => item === NAGATSUKA));

    expect(await accept({ readContents: partial })).toEqual({ accepted: 1, refused: 0, sites: 1, leftForNextPass: 1 });
    expect((await lineOf(nagatsuka)).item).toBe(NAGATSUKA);
    expect((await lineOf(other)).item).toBeNull();
  });
});
