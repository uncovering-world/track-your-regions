import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { pool } from '../../db/index.js';
import { mergePlaces, undoMerge } from './placeMerge.js';
import { joinPlacesClaimingOneItem } from './equalItemMerges.js';
import { getExperience } from './experienceQueryController.js';
import { getCurationLog } from './curationLogController.js';
import { assignExperiencesToRegions } from '../../services/sync/regionAssignmentService.js';
import { placesApartFromSql } from '../../db/keptApart.js';
import { admissionAnsweredSql } from '../../db/membership.js';

/**
 * A merge of two places and its undo (#1247, ADR-0046, ADR-0086), executed
 * against PostgreSQL.
 *
 * The fixture is the Pantheon as the catalogue holds it before a merge: a
 * place of worship and an archaeological site, two rows on one Wikidata item
 * (Q99309), each at its own coordinate and one work both link.
 * One traveller marked both rows, another only the archaeological one. Ids
 * are the fixture's own, deleted before and after.
 */

const WORSHIP = 9700;
const SITE = 9701;
/** A third place with a lower id, for a merge that folds the survivor of an earlier one. */
const MUSEUM = 9699;
const QID = 'Q9700001';
const WORK_QID = 'Q9700-merge-fixture-work';
const TWICE = '00000000-0000-4000-8000-000000009700';
const ONCE = '00000000-0000-4000-8000-000000009701';
const CURATOR = '00000000-0000-4000-8000-000000009702';
/** A world view of the fixture's: a root over two leaves, around the baths and around the Pantheon. */
const ROME = 9706;
const PIGNA = 97060;
const CIAMBELLA = 97061;
const ROTONDA = 97062;

let twiceId = 0;
let onceId = 0;
let curatorId = 0;

async function clear(): Promise<void> {
  const places = [MUSEUM, WORSHIP, SITE];
  await pool.query('DELETE FROM experience_separations WHERE original_id = ANY($1) OR separated_id = ANY($1)', [places]);
  await pool.query('DELETE FROM experience_merges WHERE survivor_id = ANY($1) OR folded_id = ANY($1)', [places]);
  await pool.query("DELETE FROM experience_sync_logs WHERE error_details @> '[{\"fixture\": \"merge\"}]'");
  await pool.query('UPDATE experiences SET merged_into_id = NULL WHERE id = ANY($1)', [places]);
  await pool.query('DELETE FROM experience_curation_log WHERE experience_id = ANY($1)', [places]);
  await pool.query('DELETE FROM experience_regions WHERE experience_id = ANY($1)', [places]);
  await pool.query('DELETE FROM experiences WHERE id = ANY($1)', [places]);
  await pool.query('DELETE FROM regions WHERE world_view_id = $1', [ROME]);
  await pool.query('DELETE FROM world_views WHERE id = $1', [ROME]);
  await pool.query('DELETE FROM treasures WHERE external_id = $1', [WORK_QID]);
  await pool.query('DELETE FROM users WHERE uuid = ANY($1::text[])', [[TWICE, ONCE, CURATOR]]);
}

/** A place at its own coordinate, with its record's view of it, as its kind's run writes them (#2652). */
async function place(id: number, source: string, at: { lon: number; lat: number }): Promise<void> {
  await pool.query(
    `INSERT INTO experiences (id, name, location) VALUES ($1, 'Pantheon (merge fixture)', ST_SetSRID(ST_MakePoint($2, $3), 4326))`,
    [id, at.lon, at.lat],
  );
  await pool.query(
    `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at, reported_location)
     SELECT $1, s.kind_id, s.id, $2, 'auto', NOW(), ST_SetSRID(ST_MakePoint($4, $5), 4326)
       FROM experience_sources s WHERE s.name = $3`,
    [id, QID, source, at.lon, at.lat],
  );
}

/** Where each source puts the Pantheon: the church at the rotunda, the archaeological record 12 m off. */
const AT_THE_ROTUNDA = { lon: 12.4768, lat: 41.8986 };
const ON_THE_PORTICO = { lon: 12.4768, lat: 41.8987 };

const coordinates = async (ids: number[]) => (await pool.query<{ id: number; lon: number; lat: number }>(
  'SELECT id, ST_X(location) AS lon, ST_Y(location) AS lat FROM experiences WHERE id = ANY($1) ORDER BY id', [ids],
)).rows;

beforeEach(async () => {
  await clear();
  const users = await pool.query<{ id: number }>(
    `INSERT INTO users (uuid, display_name, role) VALUES
       ($1, 'Twice', 'user'), ($2, 'Once', 'user'), ($3, 'A curator', 'curator') RETURNING id`,
    [TWICE, ONCE, CURATOR],
  );
  [twiceId, onceId, curatorId] = users.rows.map(row => row.id);
  await place(WORSHIP, 'Places of worship', AT_THE_ROTUNDA);
  await place(SITE, 'Archaeology', ON_THE_PORTICO);
  const work = await pool.query<{ id: number }>(
    `INSERT INTO treasures (external_id, name, treasure_type) VALUES ($1, 'Pantheon dome', 'artwork') RETURNING id`,
    [WORK_QID],
  );
  for (const id of [WORSHIP, SITE]) {
    await pool.query('INSERT INTO experience_treasures (experience_id, treasure_id) VALUES ($1, $2)', [id, work.rows[0].id]);
  }
  await pool.query(
    `INSERT INTO user_visits (user_id, experience_id, marked_at, notes, rating) VALUES
       ($1, $3, '2024-05-01', 'Mass on Sunday', 4),
       ($1, $4, '2019-08-10', 'The oculus at noon', 5),
       ($2, $4, '2022-03-03', NULL, NULL)`,
    [twiceId, onceId, WORSHIP, SITE],
  );
});

afterAll(async () => {
  await clear();
  await pool.end();
});

const placesOf = async (ids: number[]) => (await pool.query<{ id: number; merged_into_id: number | null }>(
  'SELECT id, merged_into_id FROM experiences WHERE id = ANY($1) ORDER BY id', [ids],
)).rows;

describe('a merge of two rows that are one place (ADR-0086)', () => {
  it('folds the second into the first: memberships, one work, and the visits reconciled, each keeping its coordinate', async () => {
    const outcome = await mergePlaces({ survivorId: WORSHIP, foldedId: SITE, mergedBy: null, reason: 'equal_wikidata_item' });
    expect(outcome.refusal).toBeUndefined();

    expect(await placesOf([WORSHIP, SITE])).toEqual([
      { id: WORSHIP, merged_into_id: null }, { id: SITE, merged_into_id: WORSHIP },
    ]);
    const kinds = await pool.query<{ experience_id: number }>(
      'SELECT experience_id FROM source_records WHERE experience_id = ANY($1)', [[WORSHIP, SITE]],
    );
    expect(kinds.rows.map(row => row.experience_id)).toEqual([WORSHIP, WORSHIP]);

    // One place on the ground, at the survivor's coordinate; the folded row
    // keeps its own, and each record its view (#2652).
    expect(await coordinates([WORSHIP, SITE])).toEqual([
      { id: WORSHIP, ...AT_THE_ROTUNDA }, { id: SITE, ...ON_THE_PORTICO },
    ]);
    const views = await pool.query<{ experience_id: number; lat: number }>(
      'SELECT experience_id, ST_Y(reported_location) AS lat FROM source_records WHERE experience_id = $1 ORDER BY lat', [WORSHIP],
    );
    expect(views.rows).toEqual([
      { experience_id: WORSHIP, lat: AT_THE_ROTUNDA.lat }, { experience_id: WORSHIP, lat: ON_THE_PORTICO.lat },
    ]);

    // The traveller who marked both: the earlier date, both notes, the later visit's rating.
    const twice = await pool.query(
      'SELECT marked_at::date::text AS day, notes, rating FROM user_visits WHERE user_id = $1 AND experience_id = $2',
      [twiceId, WORSHIP],
    );
    expect(twice.rows[0]).toEqual({ day: '2019-08-10', notes: 'Mass on Sunday\n\nThe oculus at noon', rating: 4 });
    // The one who marked only the folded row is marked on the place.
    const once = await pool.query('SELECT 1 FROM user_visits WHERE user_id = $1 AND experience_id = $2', [onceId, WORSHIP]);
    expect(once.rowCount).toBe(1);

    const log = await pool.query<{ curator_id: number | null; action: string }>(
      'SELECT curator_id, action FROM experience_curation_log WHERE experience_id = ANY($1)', [[WORSHIP, SITE]],
    );
    expect(log.rows).toEqual([
      { curator_id: null, action: 'merged' }, { curator_id: null, action: 'merged' },
    ]);
  });

  it.each([[], ['Q9481101']])('shows the makers its sources\' order gives at once, over its own %s, and each its own again on the undo (#3549)', async (...own) => {
    const listOf = (items: string[]) => JSON.stringify(items.map(item => ({ item, label: `Fixture ${item}`, role: 'architect' })));
    const makers = async () => (await pool.query<{ items: string[] }>(
      `SELECT ARRAY(SELECT maker_item::text FROM experience_makers m WHERE m.experience_id = e.id ORDER BY ordinal) AS items
         FROM experiences e WHERE id = ANY($1) ORDER BY id`, [[WORSHIP, SITE]],
    )).rows.map(row => row.items);
    const read = (id: number, items: string[]) => pool.query(
      "UPDATE source_records SET accepted_name = 'Pantheon', reported_makers = $2, accepted_makers = $2 WHERE experience_id = $1", [id, listOf(items)],
    );
    await read(WORSHIP, own);
    await read(SITE, ['Q9481102']);
    const merged = await mergePlaces({ survivorId: WORSHIP, foldedId: SITE, mergedBy: null, reason: 'equal_wikidata_item' });
    expect(await makers()).toEqual([own.length > 0 ? own : ['Q9481102'], ['Q9481102']]);
    expect((await undoMerge(merged.result!.mergeId, curatorId)).refusal).toBeUndefined();
    expect(await makers()).toEqual([own, ['Q9481102']]);
  });

  it.each([null, 'https://worship.example/'])('shows the website its sources\' order gives at once, over its own %s, and each its own again on the undo (#3549)', async (own) => {
    const websites = async () => (await pool.query<{ website: string | null }>(
      "SELECT metadata ->> 'website' AS website FROM experiences WHERE id = ANY($1) ORDER BY id", [[WORSHIP, SITE]],
    )).rows.map(row => row.website);
    const read = (id: number, website: string | null) => pool.query(
      "UPDATE source_records SET accepted_name = 'Pantheon', reported_website = $2, accepted_website = $2 WHERE experience_id = $1", [id, website],
    );
    const folded = 'https://dig.example/';
    await read(WORSHIP, own);
    await read(SITE, folded);
    const merged = await mergePlaces({ survivorId: WORSHIP, foldedId: SITE, mergedBy: null, reason: 'equal_wikidata_item' });
    expect(await websites()).toEqual([own ?? folded, folded]);
    expect((await undoMerge(merged.result!.mergeId, curatorId)).refusal).toBeUndefined();
    expect(await websites()).toEqual([own, folded]);
  });

  it("keeps a refusal answered by a batch answered once its record moves to the survivor (#2650)", async () => {
    // The archaeological record is refused and a batch confirmed it: the answer is only in the log, under the folded place.
    const record = await pool.query<{ id: number; kind_id: number }>(
      `UPDATE source_records SET admission = 'refused', admission_code = 'no-ruin'
        WHERE experience_id = $1 RETURNING id, kind_id`, [SITE],
    );
    const { id, kind_id: kindId } = record.rows[0];
    await pool.query(
      `INSERT INTO experience_curation_log (experience_id, curator_id, actor, action, record_id, kind_id, batch_id, details)
       VALUES ($1, $2, 'curator', 'admission_confirmed', $3, $4, gen_random_uuid(), '{}')`,
      [SITE, curatorId, id, kindId],
    );
    const answered = async () => (await pool.query<{ answered: boolean }>(
      `SELECT ${admissionAnsweredSql('m')} AS answered FROM source_records m WHERE m.id = $1`, [id],
    )).rows[0].answered;
    expect(await answered()).toBe(true);

    const outcome = await mergePlaces({ survivorId: WORSHIP, foldedId: SITE, mergedBy: null, reason: 'equal_wikidata_item' });
    expect(outcome.refusal).toBeUndefined();
    const moved = await pool.query<{ experience_id: number }>('SELECT experience_id FROM source_records WHERE id = $1', [id]);
    expect(moved.rows[0].experience_id).toBe(WORSHIP);
    expect(await answered()).toBe(true);
  });

  it('is undone exactly: both places as they were, at their own coordinates and with their visits', async () => {
    const merged = await mergePlaces({ survivorId: WORSHIP, foldedId: SITE, mergedBy: null, reason: 'equal_wikidata_item' });

    const undone = await undoMerge(merged.result!.mergeId, curatorId);

    expect(undone.refusal).toBeUndefined();
    expect(await placesOf([WORSHIP, SITE])).toEqual([
      { id: WORSHIP, merged_into_id: null }, { id: SITE, merged_into_id: null },
    ]);
    const kinds = await pool.query<{ experience_id: number }>(
      'SELECT experience_id FROM source_records WHERE experience_id = ANY($1) ORDER BY experience_id',
      [[WORSHIP, SITE]],
    );
    expect(kinds.rows.map(row => row.experience_id)).toEqual([WORSHIP, SITE]);
    expect(await coordinates([WORSHIP, SITE])).toEqual([
      { id: WORSHIP, ...AT_THE_ROTUNDA }, { id: SITE, ...ON_THE_PORTICO },
    ]);
    const visits = await pool.query(
      `SELECT user_id, experience_id, marked_at::date::text AS day, notes, rating FROM user_visits
        WHERE experience_id = ANY($1) ORDER BY user_id, experience_id`,
      [[WORSHIP, SITE]],
    );
    expect(visits.rows).toEqual([
      { user_id: twiceId, experience_id: WORSHIP, day: '2024-05-01', notes: 'Mass on Sunday', rating: 4 },
      { user_id: twiceId, experience_id: SITE, day: '2019-08-10', notes: 'The oculus at noon', rating: 5 },
      { user_id: onceId, experience_id: SITE, day: '2022-03-03', notes: null, rating: null },
    ]);

    const again = await undoMerge(merged.result!.mergeId, curatorId);
    expect(again.refusal).toMatchObject({ status: 409 });
  });

  it("moves a curator's assignment of the folded place to a region, and moves it back", async () => {
    // A region the survivor is not in: the curator's word is the only thing
    // that lists the folded place there, and nothing of the survivor's ground repeats it.
    const region = await pool.query<{ id: number }>(
      `SELECT r.id FROM regions r
        WHERE NOT EXISTS (SELECT 1 FROM experience_regions er WHERE er.region_id = r.id AND er.experience_id = ANY($1))
        ORDER BY r.id LIMIT 1`,
      [[WORSHIP, SITE]],
    );
    expect(region.rows).toHaveLength(1);
    const regionId = region.rows[0].id;
    await pool.query(
      `INSERT INTO experience_regions (experience_id, region_id, assignment_type, assigned_by) VALUES ($1, $2, 'manual', $3)`,
      [SITE, regionId, curatorId],
    );
    const holder = async () => (await pool.query<{ experience_id: number }>(
      `SELECT experience_id FROM experience_regions WHERE region_id = $1 AND assignment_type = 'manual' AND experience_id = ANY($2)`,
      [regionId, [WORSHIP, SITE]],
    )).rows.map(row => row.experience_id);

    const merged = await mergePlaces({ survivorId: WORSHIP, foldedId: SITE, mergedBy: null, reason: 'equal_wikidata_item' });
    expect(await holder()).toEqual([WORSHIP]);

    await undoMerge(merged.result!.mergeId, curatorId);
    expect(await holder()).toEqual([SITE]);
  });

  it.each([false, true])("keeps the other world views' listings of a placement still asked about, on the survivor, answered before the undo: %s (#2652)", async (answered) => {
    const regions = await pool.query<{ id: number }>(
      `SELECT r.id FROM regions r
        WHERE NOT EXISTS (SELECT 1 FROM experience_regions er WHERE er.region_id = r.id AND er.experience_id = ANY($1))
          AND NOT EXISTS (SELECT 1 FROM experience_shape_regions esr WHERE esr.region_id = r.id AND esr.experience_id = ANY($1))
        ORDER BY r.id LIMIT 1`,
      [[WORSHIP, SITE]],
    );
    expect(regions.rows).toHaveLength(1);
    const asked = regions.rows[0].id;
    // Another world view, which lists the places where their placements were.
    const elsewhereView = 97090;
    await pool.query(`INSERT INTO world_views (id, name, is_default) VALUES ($1, 'Elsewhere', false)`, [elsewhereView]);
    const listed = 97099;
    await pool.query(`INSERT INTO regions (id, world_view_id, name) VALUES ($1, $2, 'Elsewhere')`, [listed, elsewhereView]);
    // The folded place's hand placement went with an edit of its view and waits
    // for a curator; another view still lists it where it was.
    await pool.query(
      `INSERT INTO experience_regions (experience_id, region_id, assignment_type, assigned_by, former_region_name, offered_region_ids, listed_region_ids)
       VALUES ($1, $2, 'manual', $3, 'Senegal', '{}', ARRAY[$4::int])`,
      [SITE, asked, curatorId, listed],
    );
    const named = async (id: number) => (await pool.query<{ region_id: number }>(
      `SELECT region_id FROM experience_shape_regions WHERE experience_id = $1 AND basis = 'named' ORDER BY 1`, [id],
    )).rows.map(row => row.region_id);

    // The survivor's own placement, asked about too, in the view of the
    // folded one's, and the listing it keeps in the other view.
    const [own, ownAsked] = [97098, 97097];
    await pool.query(`INSERT INTO regions (id, world_view_id, name) VALUES ($1, $2, 'Its own')`, [own, elsewhereView]);
    await pool.query(
      `INSERT INTO regions (id, world_view_id, name) SELECT $1, world_view_id, 'Its own, asked' FROM regions WHERE id = $2`,
      [ownAsked, asked],
    );
    await pool.query(
      `INSERT INTO experience_regions (experience_id, region_id, assignment_type, assigned_by, former_region_name, offered_region_ids, listed_region_ids)
       VALUES ($1, $2, 'manual', $3, 'Dakar', '{}', ARRAY[$4::int])`,
      [WORSHIP, ownAsked, curatorId, own],
    );

    try {
      const merged = await mergePlaces({ survivorId: WORSHIP, foldedId: SITE, mergedBy: null, reason: 'equal_wikidata_item' });
      expect(await named(WORSHIP)).toEqual([own, listed].sort((a, b) => a - b));
      expect(await named(SITE)).toEqual([]);
      if (answered) {
        // A curator leaves the moved placement out before the undo: what it
        // listed goes, no row moves back, and the survivor's own question
        // keeps its listing.
        await pool.query(
          "DELETE FROM experience_regions WHERE experience_id = $1 AND region_id = $2 AND assignment_type = 'manual'", [WORSHIP, asked],
        );
        expect(await named(WORSHIP)).toEqual([own]);
      }
      // Undone, each takes back its own listings and nothing of the other's;
      // a placement left out lists the folded place nowhere.
      await undoMerge(merged.result!.mergeId, curatorId);
      expect(await named(SITE)).toEqual(answered ? [] : [listed]);
      expect(await named(WORSHIP)).toEqual([own]);
    } finally {
      await pool.query('DELETE FROM regions WHERE id = ANY($1::int[])', [[listed, own, ownAsked]]);
      await pool.query('DELETE FROM world_views WHERE id = $1', [elsewhereView]);
    }
  });

  describe("a curator's assignment the merge moves", () => {
    // A world view of the fixture's: boxes under one root, not the rione's
    // boundary. Both places stand at the Pantheon, in Piazza della Rotonda,
    // in Pigna; neither stands in Arco della Ciambella, behind it (ADR-0232
    // decision 5: a place is placed by its ground). The commit of every
    // merge and undo writes the same rows the spec starts from.
    let manualId = 0;
    const rowsIn = async (regionId: number) => (await pool.query<{ id: number; experience_id: number; assignment_type: string }>(
      `SELECT id, experience_id, assignment_type FROM experience_regions
        WHERE region_id = $1 AND experience_id = ANY($2) ORDER BY experience_id`,
      [regionId, [WORSHIP, SITE]],
    )).rows;
    /** The curator's word on the folded place in a region, over the row its ground gave it there. */
    const assignSite = async (regionId: number) => {
      const manual = await pool.query<{ id: number }>(
        `INSERT INTO experience_regions (experience_id, region_id, assignment_type, assigned_by, listing)
         VALUES ($1, $2, 'manual', $3, 'offered')
         ON CONFLICT (experience_id, region_id) DO UPDATE SET assignment_type = 'manual', assigned_by = $3, listing = 'offered'
         RETURNING id`,
        [SITE, regionId, curatorId],
      );
      manualId = manual.rows[0].id;
    };

    beforeEach(async () => {
      await pool.query(`INSERT INTO world_views (id, name, is_default) VALUES ($1, 'Merge fixture', false)`, [ROME]);
      await pool.query(
        `INSERT INTO regions (id, world_view_id, name, parent_region_id, is_leaf, geom) VALUES
           ($1, $4, 'Pigna', NULL, false, NULL),
           ($2, $4, 'Arco della Ciambella', $1, true, ST_Multi(ST_MakeEnvelope(12.4743, 41.8972, 12.4756, 41.8982, 4326))),
           ($3, $4, 'Piazza della Rotonda', $1, true, ST_Multi(ST_MakeEnvelope(12.4762, 41.8980, 12.4775, 41.8992, 4326)))`,
        [PIGNA, CIAMBELLA, ROTONDA, ROME],
      );
      await assignExperiencesToRegions(ROME);
    });

    it('leaves the folded place in no region, and in its own again once undone', async () => {
      const placed = async () => (await rowsIn(ROTONDA)).map(row => row.experience_id);
      expect(await placed()).toEqual([WORSHIP, SITE]);
      const merged = await mergePlaces({ survivorId: WORSHIP, foldedId: SITE, mergedBy: null, reason: 'equal_wikidata_item' });
      expect(await placed()).toEqual([WORSHIP]);
      await undoMerge(merged.result!.mergeId, curatorId);
      expect(await placed()).toEqual([WORSHIP, SITE]);
    });

    it('moves the manual row, its id kept, and moves it back', async () => {
      // Neither place's ground puts it in Arco della Ciambella.
      expect(await rowsIn(CIAMBELLA)).toEqual([]);
      await assignSite(CIAMBELLA);

      // The merge places both places at its commit, and a rebuild of the view
      // keeps the curator's row on the survivor.
      const merged = await mergePlaces({ survivorId: WORSHIP, foldedId: SITE, mergedBy: null, reason: 'equal_wikidata_item' });
      expect(await rowsIn(CIAMBELLA)).toEqual([{ id: manualId, experience_id: WORSHIP, assignment_type: 'manual' }]);
      await assignExperiencesToRegions(ROME);
      expect(await rowsIn(CIAMBELLA)).toEqual([{ id: manualId, experience_id: WORSHIP, assignment_type: 'manual' }]);

      await undoMerge(merged.result!.mergeId, curatorId);
      expect(await rowsIn(CIAMBELLA)).toEqual([{ id: manualId, experience_id: SITE, assignment_type: 'manual' }]);
    });

    it('gives the survivor back its own automatic row once the undo takes the manual one away', async () => {
      // Both places are in Pigna by their own coordinates before the merge.
      expect((await rowsIn(PIGNA)).map(row => [row.experience_id, row.assignment_type]))
        .toEqual([[WORSHIP, 'auto'], [SITE, 'auto']]);
      await assignSite(PIGNA);

      const merged = await mergePlaces({ survivorId: WORSHIP, foldedId: SITE, mergedBy: null, reason: 'equal_wikidata_item' });
      expect(await rowsIn(PIGNA)).toEqual([{ id: manualId, experience_id: WORSHIP, assignment_type: 'manual' }]);

      await undoMerge(merged.result!.mergeId, curatorId);
      expect(await rowsIn(PIGNA)).toEqual([
        { id: expect.any(Number), experience_id: WORSHIP, assignment_type: 'auto' },
        { id: manualId, experience_id: SITE, assignment_type: 'manual' },
      ]);
    });
  });

  it("carries a folded visit's trips to the survivor's visit, and the undo takes back exactly those (#2120)", async () => {
    const trip = (user: number, place: number, year: number, month: number | null = null) => pool.query(
      `INSERT INTO user_visit_trips (visit_id, year, month, first_day, last_day)
       SELECT id, $3::int, $4::int, date_first($3::int, $4::smallint, NULL, NULL), date_last($3::int, $4::smallint, NULL, NULL)
         FROM user_visits WHERE user_id = $1 AND experience_id = $2`,
      [user, place, year, month],
    );
    const tripsOf = async (user: number, place: number) => (await pool.query<{ year: number; month: number | null }>(
      `SELECT t.year, t.month FROM user_visit_trips t JOIN user_visits v ON v.id = t.visit_id
        WHERE v.user_id = $1 AND v.experience_id = $2 ORDER BY t.year, t.month`,
      [user, place],
    )).rows.map(row => [row.year, row.month]);
    // Twice was at the church in 2024 and at the site in August 2019; Once at the site in 2022.
    await trip(twiceId, WORSHIP, 2024);
    await trip(twiceId, SITE, 2019, 8);
    await trip(onceId, SITE, 2022);

    const merged = await mergePlaces({ survivorId: WORSHIP, foldedId: SITE, mergedBy: null, reason: 'equal_wikidata_item' });
    expect(await tripsOf(twiceId, WORSHIP)).toEqual([[2019, 8], [2024, null]]);
    expect(await tripsOf(onceId, WORSHIP)).toEqual([[2022, null]]);

    // A trip Twice adds while the merge stands stays with the survivor.
    await trip(twiceId, WORSHIP, 2025);
    await undoMerge(merged.result!.mergeId, curatorId);
    expect(await tripsOf(twiceId, WORSHIP)).toEqual([[2024, null], [2025, null]]);
    expect(await tripsOf(onceId, WORSHIP)).toEqual([]);
    expect(await tripsOf(twiceId, SITE)).toEqual([[2019, 8]]);
    expect(await tripsOf(onceId, SITE)).toEqual([[2022, null]]);
  });

  it('refuses two places of one kind, and changes nothing', async () => {
    await pool.query(
      `UPDATE source_records SET kind_id = (SELECT kind_id FROM experience_sources WHERE name = 'Places of worship')
        WHERE experience_id = $1`,
      [SITE],
    );

    const outcome = await mergePlaces({ survivorId: WORSHIP, foldedId: SITE, mergedBy: curatorId, reason: 'curator' });

    expect(outcome.refusal).toMatchObject({ status: 409 });
    expect(await placesOf([WORSHIP, SITE])).toEqual([
      { id: WORSHIP, merged_into_id: null }, { id: SITE, merged_into_id: null },
    ]);
  });

  it('joins the places claiming one Wikidata item into the one with the lower id', async () => {
    const report = await joinPlacesClaimingOneItem([QID]);

    expect(report.merged).toEqual([expect.objectContaining({ qid: QID, survivorId: WORSHIP, foldedId: SITE })]);
    expect(report.refused).toEqual([]);
    expect((await placesOf([SITE]))[0].merged_into_id).toBe(WORSHIP);
  });

  it('never joins again a pair a curator took apart: the undone join is their word', async () => {
    const first = await joinPlacesClaimingOneItem([QID]);
    expect(first.merged).toHaveLength(1);
    expect((await undoMerge(first.merged[0].mergeId, curatorId)).refusal).toBeUndefined();

    const again = await joinPlacesClaimingOneItem([QID]);

    expect(again).toEqual({ merged: [], refused: [] });
    expect((await placesOf([SITE]))[0].merged_into_id).toBeNull();
  });

  describe('a word that two places are not one (#3428)', () => {
    const TWO = `INSERT INTO experience_merge_proposals
      (place_a, place_b, distance_m, name_similarity, exact, reach_m, answer, answered_by, answered_at, answered_by_catalogue)
      VALUES ($1, $2, 12, 0.9, false, 300, 'two', $3, NOW(), $3::int IS NULL)`;
    const REFUSED = { refusal: { status: 409, error: 'A curator said the two are not one place' } };
    const joinPair = () => mergePlaces({ survivorId: WORSHIP, foldedId: SITE, mergedBy: null, reason: 'equal_wikidata_item' });

    /** The places a curator said `id` is not, as a run of the markers reads them. */
    const apartFrom = async (id: number) =>
      (await pool.query<{ apart: number[] }>(`SELECT ${placesApartFromSql('e.id')} AS apart FROM experiences e WHERE e.id = $1`, [id])).rows[0].apart;

    /** Every reader keeps the two apart, the join's merge too, where the word came after the join read its pairs. */
    async function expectApart(): Promise<void> {
      expect(await apartFrom(WORSHIP)).toContain(SITE);
      expect(await apartFrom(SITE)).toContain(WORSHIP);
      expect(await joinPlacesClaimingOneItem([QID])).toEqual({ merged: [], refused: [] });
      expect(await joinPair()).toEqual(REFUSED);
      expect((await placesOf([SITE]))[0].merged_into_id).toBeNull();
    }

    it("holds as a curator's two places on the pair, and a curator may still merge the two by hand", async () => {
      await pool.query(TWO, [WORSHIP, SITE, curatorId]);
      await expectApart();
      const byHand = await mergePlaces({ survivorId: WORSHIP, foldedId: SITE, mergedBy: curatorId, reason: 'curator' });
      expect(byHand.refusal).toBeUndefined();
    });

    it("is not the catalogue's own two places, given before both claimed the item", async () => {
      await pool.query(TWO, [WORSHIP, SITE, null]);
      expect(await apartFrom(WORSHIP)).toEqual([]);
      expect((await joinPlacesClaimingOneItem([QID])).merged).toHaveLength(1);
    });

    it("holds as a curator's separation of one from the other", async () => {
      await pool.query(
        `INSERT INTO experience_separations (original_id, separated_id, separated_by, moved) VALUES ($1, $2, $3, '{}')`,
        [SITE, WORSHIP, curatorId],
      );
      await expectApart();
    });

    it("is not the catalogue's own separation, and still is a curator's whose account is gone (ADR-0301)", async () => {
      const separated = `INSERT INTO experience_separations (original_id, separated_id, separated_by, moved) VALUES ($1, $2, NULL, $3)`;
      await pool.query(separated, [SITE, WORSHIP, '{}']);
      await expectApart();
      await pool.query(`UPDATE experience_separations SET moved = '{"catalogue": "other-place"}' WHERE original_id = $1`, [SITE]);
      expect((await joinPlacesClaimingOneItem([QID])).merged).toHaveLength(1);
    });

    it('holds for the place that one of the two has become part of', async () => {
      await place(MUSEUM, 'Monuments & memorials', AT_THE_ROTUNDA);
      await pool.query(TWO, [MUSEUM, SITE, curatorId]);
      expect((await mergePlaces({ survivorId: WORSHIP, foldedId: MUSEUM, mergedBy: curatorId, reason: 'curator' })).refusal).toBeUndefined();
      await expectApart();
    });
  });

  it('keeps a visit a traveller wrote to after the merge when it is undone', async () => {
    const merged = await mergePlaces({ survivorId: WORSHIP, foldedId: SITE, mergedBy: null, reason: 'equal_wikidata_item' });
    await pool.query(
      `UPDATE user_visits SET notes = 'Went back for the dome at dusk' WHERE user_id = $1 AND experience_id = $2`,
      [onceId, WORSHIP],
    );

    await undoMerge(merged.result!.mergeId, curatorId);

    const kept = await pool.query('SELECT notes FROM user_visits WHERE user_id = $1 AND experience_id = $2', [onceId, WORSHIP]);
    expect(kept.rows).toEqual([{ notes: 'Went back for the dome at dusk' }]);
  });

  it("answers the folded place's address with the surviving place's card, down a chain of merges", async () => {
    await pool.query(
      `INSERT INTO experiences (id, name, location)
       VALUES ($1, 'Pantheon (merge fixture museum)', ST_SetSRID(ST_MakePoint(12.4768, 41.8986), 4326))`,
      [MUSEUM],
    );
    await pool.query(
      `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at)
       SELECT $1, s.kind_id, s.id, 'Q9699001', 'auto', NOW() FROM experience_sources s WHERE s.name = 'Art Museums'`,
      [MUSEUM],
    );
    const read = (id: number) => getExperience({ params: { id }, caller: undefined });

    await mergePlaces({ survivorId: WORSHIP, foldedId: SITE, mergedBy: null, reason: 'equal_wikidata_item' });
    expect((await read(SITE)).id).toBe(WORSHIP);

    await mergePlaces({ survivorId: MUSEUM, foldedId: WORSHIP, mergedBy: curatorId, reason: 'curator' });
    expect((await read(SITE)).id).toBe(MUSEUM);
    expect((await read(WORSHIP)).id).toBe(MUSEUM);
  });

  it('refuses to undo a merge whose survivor has since been merged into another place', async () => {
    await pool.query(
      `INSERT INTO experiences (id, name, location)
       VALUES ($1, 'Pantheon (merge fixture museum)', ST_SetSRID(ST_MakePoint(12.4768, 41.8986), 4326))`,
      [MUSEUM],
    );
    await pool.query(
      `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at)
       SELECT $1, s.kind_id, s.id, 'Q9699001', 'auto', NOW() FROM experience_sources s WHERE s.name = 'Art Museums'`,
      [MUSEUM],
    );
    const first = await mergePlaces({ survivorId: WORSHIP, foldedId: SITE, mergedBy: null, reason: 'equal_wikidata_item' });
    const second = await mergePlaces({ survivorId: MUSEUM, foldedId: WORSHIP, mergedBy: curatorId, reason: 'curator' });
    expect(second.refusal).toBeUndefined();

    const undone = await undoMerge(first.result!.mergeId, curatorId);

    expect(undone.refusal).toMatchObject({ status: 409 });
    expect((await placesOf([SITE]))[0].merged_into_id).toBe(WORSHIP);
  });

  it("reads the decisions made about every entry folded into the place, down a chain, while the merges stand (#1366)", async () => {
    await pool.query(
      `INSERT INTO experiences (id, name, location)
       VALUES ($1, 'Pantheon (merge fixture museum)', ST_SetSRID(ST_MakePoint(12.4768, 41.8986), 4326))`,
      [MUSEUM],
    );
    await pool.query(
      `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at)
       SELECT $1, s.kind_id, s.id, 'Q9699001', 'auto', NOW() FROM experience_sources s WHERE s.name = 'Art Museums'`,
      [MUSEUM],
    );
    // The archaeological site's admission was pinned before any merge.
    await pool.query(
      `INSERT INTO experience_curation_log (experience_id, curator_id, action, details)
       VALUES ($1, $2, 'admission_overridden', '{"reason": "an ancient temple"}')`,
      [SITE, curatorId],
    );
    const first = await mergePlaces({ survivorId: WORSHIP, foldedId: SITE, mergedBy: null, reason: 'equal_wikidata_item' });
    const second = await mergePlaces({ survivorId: MUSEUM, foldedId: WORSHIP, mergedBy: curatorId, reason: 'curator' });
    const history = () => getCurationLog({ params: { id: MUSEUM }, caller: { id: curatorId, role: 'admin' } as Express.User });

    const log = await history();
    expect(log.find(entry => entry.action === 'admission_overridden')).toMatchObject({
      folded_id: SITE, folded_name: 'Pantheon (merge fixture)', details: { reason: 'an ancient temple' },
    });
    // Each merge once: the museum's own, and the place of worship's fold of the
    // site — never a folded entry's copy of the merge that folded it.
    expect(log.filter(entry => entry.action === 'merged').map(entry => [entry.folded_id, entry.details?.mergeId]))
      .toEqual(expect.arrayContaining([[null, second.result!.mergeId], [WORSHIP, first.result!.mergeId]]));
    expect(log.filter(entry => entry.action === 'merged')).toHaveLength(2);

    expect((await undoMerge(second.result!.mergeId, curatorId)).refusal).toBeUndefined();
    expect((await history()).filter(entry => entry.folded_id !== null)).toEqual([]);
  });

  it("keeps a folded entry's earlier merge into another place, since undone, in the history (#1366)", async () => {
    await pool.query(
      `INSERT INTO experiences (id, name, location)
       VALUES ($1, 'Pantheon (merge fixture museum)', ST_SetSRID(ST_MakePoint(12.4768, 41.8986), 4326))`,
      [MUSEUM],
    );
    await pool.query(
      `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at)
       SELECT $1, s.kind_id, s.id, 'Q9699001', 'auto', NOW() FROM experience_sources s WHERE s.name = 'Art Museums'`,
      [MUSEUM],
    );
    // The site went into the museum first, by mistake, and came back out.
    const wrong = await mergePlaces({ survivorId: MUSEUM, foldedId: SITE, mergedBy: curatorId, reason: 'curator' });
    expect((await undoMerge(wrong.result!.mergeId, curatorId)).refusal).toBeUndefined();
    const right = await mergePlaces({ survivorId: WORSHIP, foldedId: SITE, mergedBy: null, reason: 'equal_wikidata_item' });

    const log = await getCurationLog({ params: { id: WORSHIP }, caller: { id: curatorId, role: 'admin' } as Express.User });
    const merges = log.filter(entry => entry.action === 'merged' || entry.action === 'merge_undone')
      .map(entry => [entry.action, entry.folded_id, entry.details?.mergeId]);
    expect(merges).toHaveLength(3);
    expect(merges).toEqual(expect.arrayContaining([
      ['merged', null, right.result!.mergeId],
      ['merged', SITE, wrong.result!.mergeId],
      ['merge_undone', SITE, wrong.result!.mergeId],
    ]));
  });

  it('undoes two merges into one place last first', async () => {
    await pool.query(
      `INSERT INTO experiences (id, name, location)
       VALUES ($1, 'Pantheon (merge fixture monument)', ST_SetSRID(ST_MakePoint(12.4768, 41.8986), 4326))`,
      [MUSEUM],
    );
    await pool.query(
      `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at)
       SELECT $1, s.kind_id, s.id, 'Q9699001', 'auto', NOW() FROM experience_sources s WHERE s.name = 'Public art'`,
      [MUSEUM],
    );
    // Both fold into the place of worship, the monument second.
    const first = await mergePlaces({ survivorId: WORSHIP, foldedId: SITE, mergedBy: null, reason: 'equal_wikidata_item' });
    const second = await mergePlaces({ survivorId: WORSHIP, foldedId: MUSEUM, mergedBy: curatorId, reason: 'curator' });

    expect((await undoMerge(first.result!.mergeId, curatorId)).refusal).toMatchObject({ status: 409 });
    expect((await undoMerge(second.result!.mergeId, curatorId)).refusal).toBeUndefined();
    expect((await undoMerge(first.result!.mergeId, curatorId)).refusal).toBeUndefined();
    expect(await placesOf([MUSEUM, WORSHIP, SITE])).toEqual([
      { id: MUSEUM, merged_into_id: null }, { id: WORSHIP, merged_into_id: null }, { id: SITE, merged_into_id: null },
    ]);
  });
});
