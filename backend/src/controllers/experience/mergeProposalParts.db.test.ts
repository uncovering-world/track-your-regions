import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { pool } from '../../db/index.js';
import { answerMergeProposalsOneByOne, mergeProposalsScope, openPairs, type AdmittedPairs } from './mergeProposalController.js';
import { queryMergeProposals } from './reviewQueueMergeProposals.js';
import type { MergeGroup } from '../../api/responses/mergeGroup.js';

/** Every pair admitted, with no region: the scope is `mergeProposalsScope`'s, read in its own specs. */
const ANY_PAIR: AdmittedPairs = { has: () => true, get: () => null };

/**
 * A serial site's part and another kind's row near and alike, proposed as one
 * place like any two places (#1250), against PostgreSQL. The fixture is
 * Mtskheta as the World Heritage run parts it: the site, its part
 * Svetitskhoveli Cathedral (no kind of its own, its item on its record in
 * World Heritage components) and the Places of worship row of the same name
 * 62 m off. The cathedral row has the lower id, so its card asks the pair.
 * Ids are the fixture's own, deleted before and after.
 */

const CATHEDRAL = 9750;
const SITE = 9751;
const PART = 9752;
/** A second part of the site, under a lower id than the cathedral row, so its card is the part's own. */
const BAPTISTERY = 9749;
const PLACES = [BAPTISTERY, CATHEDRAL, SITE, PART];
const CURATOR = '00000000-0000-4000-8000-000000009750';
const ITEM = 'Q1152972';
let curatorId = 0;
let proposalId = 0;

async function clear(): Promise<void> {
  await pool.query('DELETE FROM experience_merge_proposals WHERE place_a = ANY($1) OR place_b = ANY($1)', [PLACES]);
  await pool.query('DELETE FROM experience_merges WHERE survivor_id = ANY($1) OR folded_id = ANY($1)', [PLACES]);
  await pool.query('DELETE FROM experience_curation_log WHERE experience_id = ANY($1)', [PLACES]);
  await pool.query('DELETE FROM experience_parts WHERE whole_id = ANY($1) OR part_id = ANY($1)', [PLACES]);
  await pool.query('UPDATE experiences SET merged_into_id = NULL WHERE id = ANY($1)', [PLACES]);
  await pool.query('DELETE FROM experiences WHERE id = ANY($1)', [PLACES]);
  await pool.query('DELETE FROM users WHERE uuid = $1', [CURATOR]);
}

/** A place standing at `lon`, with its record in `source`'s kind; a part, with `source` null, holds no kind. */
async function place(id: number, name: string, source: string | null, lon: number): Promise<void> {
  await pool.query(
    `INSERT INTO experiences (id, name, location) VALUES ($1, $2, ST_SetSRID(ST_MakePoint($3, 41.8421), 4326))`,
    [id, name, lon],
  );
  if (source === null) return;
  // The id the source knows the place by, in its scheme: a World Heritage site's number, else an item.
  const key = source === 'UNESCO World Heritage Sites' ? String(id) : `Q${id}001`;
  await pool.query(
    `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at)
     SELECT $1, s.kind_id, s.id, $2, 'auto', NOW() FROM experience_sources s WHERE s.name = $3`,
    [id, key, source],
  );
}

beforeEach(async () => {
  await clear();
  curatorId = (await pool.query<{ id: number }>(
    `INSERT INTO users (uuid, display_name, role) VALUES ($1, 'A curator', 'curator') RETURNING id`, [CURATOR],
  )).rows[0].id;
  await place(CATHEDRAL, 'Svetitskhoveli Cathedral', 'Places of worship', 44.7208);
  await place(SITE, 'Historical Monuments of Mtskheta (fixture)', 'UNESCO World Heritage Sites', 44.7200);
  await place(PART, 'Svetitskhoveli Cathedral', null, 44.72155);
  // The part's record in the site makes it a part; the run then records the component's item on it.
  await pool.query(
    `INSERT INTO source_records (experience_id, whole_id, source_id, external_id) VALUES ($2, $1, 10, '108bis-003')`,
    [SITE, PART],
  );
  await pool.query('UPDATE source_records SET wikidata_items = ARRAY[$2] WHERE experience_id = $1 AND source_id = 10 AND whole_id IS NOT NULL', [PART, ITEM]);
  proposalId = (await pool.query<{ id: number }>(
    `INSERT INTO experience_merge_proposals (place_a, place_b, distance_m, name_similarity, exact, reach_m)
     VALUES ($1, $2, 62, 1, false, 300) RETURNING id`,
    [CATHEDRAL, PART],
  )).rows[0].id;
});

afterAll(async () => {
  await clear();
  await pool.end();
});

describe("a serial site's part proposed as one place with another kind's row (#1250)", () => {
  it('is open, and scoped by the part\'s site as well as by the other place', async () => {
    expect(await openPairs(CATHEDRAL, 'all')).toEqual([proposalId]);
    // A curator of World Heritage alone answers it: the part is in scope through its site.
    await pool.query(
      `INSERT INTO curator_assignments (user_id, scope_type, source_id, assigned_by)
       SELECT $1, 'source', s.id, $1 FROM experience_sources s WHERE s.name = 'UNESCO World Heritage Sites'`,
      [curatorId],
    );
    expect([...(await mergeProposalsScope(curatorId, 'curator', CATHEDRAL)).pairs.keys()]).toEqual([proposalId]);
  });

  it("names the part's site and its line on the card, with the component's item", async () => {
    const result = await queryMergeProposals([CATHEDRAL]);
    const { places } = result.rows[0].merge_group as MergeGroup;
    expect(places).toMatchObject([
      { id: CATHEDRAL, kinds: ['Places of worship'], partOf: null },
      {
        id: PART, kinds: [], wikidataItem: ITEM,
        partOf: { id: SITE, name: 'Historical Monuments of Mtskheta (fixture)', ref: '108bis-003', kinds: ['World Heritage Sites'] },
      },
    ]);
  });

  it("asks a part's own card under its site's kind, a part being in no kind of its own", async () => {
    await place(BAPTISTERY, 'Svetitskhoveli Baptistery', null, 44.72150);
    // Its record in the site, in World Heritage components, under a reference of the fixture's own ids.
    await pool.query(
      `INSERT INTO source_records (experience_id, whole_id, source_id, external_id)
       SELECT $2, $1, s.id, $3 FROM experience_sources s WHERE s.name = 'World Heritage components'`,
      [SITE, BAPTISTERY, `${SITE}-${String(BAPTISTERY % 1000).padStart(3, '0')}`],
    );
    await pool.query(
      `INSERT INTO experience_merge_proposals (place_a, place_b, distance_m, name_similarity, exact, reach_m)
       VALUES ($1, $2, 40, 0.8, false, 300)`,
      [BAPTISTERY, CATHEDRAL],
    );
    const { rows } = await queryMergeProposals([BAPTISTERY]);
    const worldHeritage = await pool.query<{ id: number; name: string }>(
      `SELECT k.id, k.name FROM experience_kinds k JOIN experience_sources s ON s.kind_id = k.id
        WHERE s.name = 'UNESCO World Heritage Sites'`,
    );
    expect(rows[0]).toMatchObject({ id: BAPTISTERY, kind_id: worldHeritage.rows[0].id, kind_name: worldHeritage.rows[0].name, kind_type: null });
    // The id it is shown under is its site's, as its kind is: a part has none of its own,
    // and the queue's schema refuses a row with none.
    const site = await pool.query<{ external_id: string }>(
      `SELECT external_id FROM source_records WHERE experience_id = $1 AND kind_id IS NOT NULL`, [SITE],
    );
    expect(rows[0].external_id).toBe(site.rows[0].external_id);
  });

  it('makes one place of the two, the part relation moving onto the row that stays', async () => {
    const outcome = await answerMergeProposalsOneByOne(CATHEDRAL, { id: curatorId, role: 'curator' }, [{ proposalId, answer: 'one' }], ANY_PAIR);
    expect(outcome.refused).toEqual([]);
    expect(outcome.merged).toHaveLength(1);
    const relation = await pool.query<{ part_id: number }>('SELECT part_id FROM experience_parts WHERE whole_id = $1', [SITE]);
    expect(relation.rows).toEqual([{ part_id: CATHEDRAL }]);
  });
});
