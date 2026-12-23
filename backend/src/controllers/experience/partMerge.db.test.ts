import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { pool } from '../../db/index.js';
import { writeComponentLines } from '../../services/sync/componentLineWriter.js';
import { mergePlaces, undoMerge, WHOLE_REFUSAL } from './placeMerge.js';
import { separateMembership, undoSeparation } from './membershipSeparation.js';
import { answerComponentItemsUnderLock } from './componentItemController.js';
import { joinPlacesClaimingOneItem } from './equalItemMerges.js';
import { correctPlace } from './placeCorrectionController.js';

/**
 * A part of a serial site merged with another kind's place (ADR-0100 decision
 * 4, #1250), against PostgreSQL. The fixture is Ancient Thebes as the World
 * Heritage run leaves it, the Temple of Karnak and the Luxor Temple its parts,
 * and the Karnak Temple Complex of Places of worship, one place with the
 * Temple of Karnak on the ground, a few metres from the component's line.
 */

const THEBES = 9960;
const COMPLEX = 9961;
const KARNAK = { name: 'Temple of Karnak', ref: '87-001', lon: 32.6573, lat: 25.7188 };
const LUXOR = { name: 'Luxor Temple', ref: '87-002', lon: 32.6390, lat: 25.6995 };
const ADMIN = '00000000-0000-4000-8000-000000009960';

let run: { sourceId: number; syncLogId: number | null };
let adminId = 0;

const PLACES = `(SELECT part_id FROM experience_parts WHERE whole_id = ${THEBES}
                 UNION SELECT folded_id FROM experience_merges WHERE survivor_id = ${COMPLEX})`;

async function clear(): Promise<void> {
  // A place a separation made, before the record that names it goes.
  const separated = (await pool.query<{ id: number }>(
    `SELECT separated_id AS id FROM experience_separations
      WHERE original_id = $1 OR original_id IN (SELECT part_id FROM experience_parts WHERE whole_id = $2)`, [COMPLEX, THEBES],
  )).rows.map(row => row.id);
  await pool.query('DELETE FROM experience_separations WHERE separated_id = ANY($1::int[])', [separated]);
  await pool.query('DELETE FROM experience_merges WHERE survivor_id = ANY($1::int[]) OR folded_id = ANY($1::int[])', [separated]);
  await pool.query('DELETE FROM place_identifier_verdicts WHERE experience_id IN (SELECT part_id FROM experience_parts WHERE whole_id = $1)', [THEBES]);
  await pool.query('UPDATE experiences SET merged_into_id = NULL WHERE id = ANY($1::int[])', [separated]);
  await pool.query('DELETE FROM experience_curation_log WHERE experience_id = ANY($1::int[])', [separated]);
  await pool.query('DELETE FROM experiences WHERE id = ANY($1::int[])', [separated]);
  await pool.query(`DELETE FROM experience_merges WHERE survivor_id = $1 OR folded_id = $1`, [COMPLEX]);
  // The complex itself may be the folded one: a gated arrival folds into the part.
  await pool.query(`UPDATE experiences SET merged_into_id = NULL WHERE id IN ${PLACES} OR id = ANY($1::int[])`, [[THEBES, COMPLEX]]);
  await pool.query(`DELETE FROM experiences WHERE id IN ${PLACES} AND id <> $1`, [COMPLEX]);
  await pool.query(`DELETE FROM experiences WHERE id IN (SELECT experience_id FROM source_records
                     WHERE source_id = 10 AND whole_id = $2 AND experience_id <> ALL($1::int[]))`, [[THEBES, COMPLEX], THEBES]);
  // A temple a merge folded, whose record went to the survivor.
  const foldedIn = (await pool.query<{ id: number }>(
    'SELECT id FROM experiences WHERE merged_into_id = ANY($1::int[])', [[THEBES, COMPLEX]],
  )).rows.map(row => row.id);
  await pool.query('UPDATE experiences SET merged_into_id = NULL WHERE id = ANY($1::int[])', [foldedIn]);
  const gone = [THEBES, COMPLEX, ...foldedIn];
  await pool.query('DELETE FROM experience_curation_log WHERE experience_id = ANY($1::int[])', [gone]);
  await pool.query('DELETE FROM experiences WHERE id = ANY($1::int[])', [gone]);
  await pool.query('DELETE FROM users WHERE uuid = $1', [ADMIN]);
}

/** Thebes' parts, by their component reference. */
async function parts() {
  return (await pool.query<{ part_id: number; external_ref: string; name: string }>(
    `SELECT p.part_id, pr.external_id AS external_ref, e.name FROM experience_parts p
       JOIN source_records pr ON pr.experience_id = p.part_id AND pr.whole_id = p.whole_id AND pr.source_id = 10 JOIN experiences e ON e.id = p.part_id
      WHERE p.whole_id = $1 ORDER BY pr.external_id`, [THEBES],
  )).rows;
}

const complex = async () => (await pool.query<{ name: string; lon: number; lat: number; curated: string[] }>(
  `SELECT name, ST_X(location) AS lon, ST_Y(location) AS lat, curated_fields AS curated FROM experiences WHERE id = $1`,
  [COMPLEX],
)).rows[0];

beforeEach(async () => {
  await clear();
  adminId = (await pool.query<{ id: number }>(
    `INSERT INTO users (uuid, display_name, role) VALUES ($1, 'An admin', 'admin') RETURNING id`, [ADMIN],
  )).rows[0].id;
  const heritage = (await pool.query<{ id: number; kind_id: number }>(
    `SELECT id, kind_id FROM experience_sources WHERE name = 'UNESCO World Heritage Sites'`,
  )).rows[0];
  run = { syncLogId: null, sourceId: heritage.id };
  await pool.query(
    `INSERT INTO experiences (id, name, location)
     VALUES ($1, 'Ancient Thebes (part merge fixture)', ST_SetSRID(ST_MakePoint(32.65, 25.71), 4326))`,
    [THEBES],
  );
  await pool.query(
    `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at)
     VALUES ($1, $2, $3, '9960', 'auto', NOW())`,
    [THEBES, heritage.kind_id, heritage.id],
  );
  await writeComponentLines(THEBES, [KARNAK, LUXOR], run);

  await pool.query(
    `INSERT INTO experiences (id, name, location)
     VALUES ($1, 'Karnak Temple Complex', ST_SetSRID(ST_MakePoint(32.6575, 25.7189), 4326))`,
    [COMPLEX],
  );
  await pool.query(
    `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at,
                                 reported_name, reported_location, accepted_name, accepted_location)
     SELECT $1, s.kind_id, s.id, 'Q9961001', 'auto', NOW(), 'Karnak Temple Complex', ST_SetSRID(ST_MakePoint(32.6575, 25.7189), 4326),
            'Karnak Temple Complex', ST_SetSRID(ST_MakePoint(32.6575, 25.7189), 4326)
       FROM experience_sources s WHERE s.name = 'Places of worship'`,
    [COMPLEX],
  );
});

afterAll(async () => {
  await clear();
  await pool.end();
});

/** Fold the Temple of Karnak into the Karnak Temple Complex, as the catalogue's merge on an equal item would. */
async function mergeKarnak(): Promise<{ templeId: number; mergeId: number }> {
  const templeId = (await parts()).find(p => p.external_ref === KARNAK.ref)!.part_id;
  const outcome = await mergePlaces({ survivorId: COMPLEX, foldedId: templeId, mergedBy: null, reason: 'equal_wikidata_item' });
  expect(outcome.refusal).toBeUndefined();
  return { templeId, mergeId: outcome.result!.mergeId };
}

describe('a part merged with another kind\'s place (ADR-0100 decision 4)', () => {
  it('makes the place the part: the site keeps its part, under the same reference', async () => {
    const { templeId } = await mergeKarnak();
    const now = await parts();
    expect(now.map(p => p.external_ref)).toEqual(['87-001', '87-002']);
    expect(now[0].part_id).toBe(COMPLEX);
    const temple = await pool.query<{ merged_into_id: number }>('SELECT merged_into_id FROM experiences WHERE id = $1', [templeId]);
    expect(temple.rows[0].merged_into_id).toBe(COMPLEX);
    // The component's record moved to the complex, which keeps its coordinate (#2652).
    const line = await pool.query<{ experience_id: number }>(
      'SELECT experience_id FROM source_records WHERE source_id = 10 AND whole_id = $1 AND external_id = $2',
      [THEBES, KARNAK.ref],
    );
    expect(line.rows).toEqual([{ experience_id: COMPLEX }]);
    expect([(await complex()).lon, (await complex()).lat]).toEqual([32.6575, 25.7189]);
  });

  it('keeps the place its own name and anchor, and the site no new part, when the site\'s run writes again', async () => {
    await mergeKarnak();
    const before = await complex();
    await writeComponentLines(THEBES, [{ ...KARNAK, name: 'Temple of Amun-Ra at Karnak' }, LUXOR], run);

    const after = await complex();
    expect(after.name).toBe('Karnak Temple Complex');
    expect([after.lon, after.lat]).toEqual([before.lon, before.lat]);
    expect((await parts()).map(p => [p.external_ref, p.part_id === COMPLEX])).toEqual([['87-001', true], ['87-002', false]]);
  });

  it("writes what the site's list says of the component on the record the merge carried", async () => {
    await mergeKarnak();
    // Renamed, and 5 m east: the same component under the same reference.
    await writeComponentLines(THEBES, [{ ...KARNAK, name: 'Temple of Amun-Ra at Karnak', lon: KARNAK.lon + 0.00005 }, LUXOR], run);

    const record = await pool.query<{ name: string; lon: number }>(
      `SELECT reported_name AS name, ST_X(reported_location) AS lon FROM source_records
        WHERE experience_id = $1 AND source_id = 10 AND whole_id IS NOT NULL`, [COMPLEX],
    );
    expect(record.rows).toEqual([{ name: 'Temple of Amun-Ra at Karnak', lon: KARNAK.lon + 0.00005 }]);
  });

  it('gives the site its part back on the undo', async () => {
    const { templeId, mergeId } = await mergeKarnak();
    const outcome = await undoMerge(mergeId, adminId);
    expect(outcome.refusal).toBeUndefined();
    expect((await parts()).map(p => [p.external_ref, p.part_id])[0]).toEqual(['87-001', templeId]);
    const relations = await pool.query('SELECT 1 FROM experience_parts WHERE part_id = $1', [COMPLEX]);
    expect(relations.rowCount).toBe(0);
  });

  it('gives the part back its line\'s name on the undo where the kinded place folded into the part', async () => {
    const templeId = (await parts()).find(p => p.external_ref === KARNAK.ref)!.part_id;
    const outcome = await mergePlaces({ survivorId: templeId, foldedId: COMPLEX, mergedBy: null, reason: 'equal_wikidata_item' });
    expect(outcome.refusal).toBeUndefined();
    await writeComponentLines(THEBES, [{ ...KARNAK, name: 'Temple of Amun-Ra at Karnak' }, LUXOR], run);
    expect((await undoMerge(outcome.result!.mergeId, adminId)).refusal).toBeUndefined();
    const temple = await pool.query<{ name: string }>('SELECT name FROM experiences WHERE id = $1', [templeId]);
    expect(temple.rows[0].name).toBe('Temple of Amun-Ra at Karnak');
  });

  it('gives a part of its own the picture and texts it showed back on the undo, and leaves what a curator claimed meanwhile', async () => {
    const templeId = (await parts()).find(p => p.external_ref === KARNAK.ref)!.part_id;
    const shown = async () => (await pool.query(
      `SELECT subtitle, image_url AS image, metadata -> 'imageCredit' ->> 'author' AS author, metadata ->> 'wikipediaUrl' AS article,
              ST_X(location) AS lon FROM experiences WHERE id = $1`, [templeId],
    )).rows[0];
    const show = (author: string) => pool.query(
      `UPDATE experiences SET subtitle = $2, image_url = $3, metadata = jsonb_build_object('wikipediaUrl', $4::text,
              'imageCredit', jsonb_build_object('author', $2::text, 'license', 'CC BY-SA 4.0', 'licenseUrl', NULL)) WHERE id = $1`,
      [templeId, author, `http://commons.wikimedia.org/wiki/Special:FilePath/${author}.jpg`, `https://en.wikipedia.org/wiki/${author}`],
    );
    await show('Pylon');
    const before = await shown();
    await pool.query(
      `UPDATE source_records SET accepted_subtitle = 'The complex', accepted_image_url = 'http://commons.wikimedia.org/wiki/Special:FilePath/Lake.jpg',
              accepted_image_credit = '{"author": "Lake"}', accepted_wikipedia_url = 'https://en.wikipedia.org/wiki/Karnak'
        WHERE experience_id = $1 AND kind_id IS NOT NULL`, [COMPLEX],
    );
    const pair = { survivorId: templeId, foldedId: COMPLEX };

    const first = await mergePlaces({ ...pair, mergedBy: null, reason: 'equal_wikidata_item' });
    expect(await shown()).toMatchObject({ subtitle: 'The complex', author: 'Lake', article: 'https://en.wikipedia.org/wiki/Karnak' });
    expect((await undoMerge(first.result!.mergeId, adminId)).refusal).toBeUndefined();
    expect(await shown()).toEqual(before);

    // No run joins the two again after that: a curator does (#3428).
    const second = await mergePlaces({ ...pair, mergedBy: adminId, reason: 'curator' });
    await pool.query(`UPDATE experiences SET subtitle = 'Mine', curated_fields = '{subtitle}' WHERE id = $1`, [templeId]);
    expect((await undoMerge(second.result!.mergeId, adminId)).refusal).toBeUndefined();
    expect(await shown()).toEqual({ ...before, subtitle: 'Mine' });
  });

  it('refuses to fold a site and its own part into one place, a place made of parts never being merged', async () => {
    await mergeKarnak();
    const outcome = await mergePlaces({ survivorId: THEBES, foldedId: COMPLEX, mergedBy: adminId, reason: 'curator' });
    expect(outcome.refusal).toEqual({ status: 409, error: WHOLE_REFUSAL });
  });

  it('moves the place and claims its coordinate when a curator corrects it', async () => {
    await mergeKarnak();
    await correctPlace({
      params: { id: COMPLEX },
      body: { latitude: 25.7190, longitude: 32.6580 },
      caller: { id: adminId, role: 'admin' } as Express.User,
    } as never);
    const after = await complex();
    expect([after.lon, after.lat]).toEqual([32.658, 25.719]);
    expect(after.curated).toContain('location');
    // The complex answers for itself: the correction is in its own history, not the site's.
    const logged = await pool.query<{ experience_id: number }>(
      `SELECT experience_id FROM experience_curation_log WHERE action = 'location_edited' AND experience_id = ANY($1::int[])`,
      [[THEBES, COMPLEX]],
    );
    expect(logged.rows).toEqual([{ experience_id: COMPLEX }]);
  });

  it('gives the part back its line\'s name on the undo, where the site\'s run renamed it meanwhile', async () => {
    const { templeId, mergeId } = await mergeKarnak();
    await writeComponentLines(THEBES, [{ ...KARNAK, name: 'Temple of Amun-Ra at Karnak' }, LUXOR], run);
    expect((await undoMerge(mergeId, adminId)).refusal).toBeUndefined();
    const temple = await pool.query<{ name: string }>('SELECT name FROM experiences WHERE id = $1', [templeId]);
    expect(temple.rows[0].name).toBe('Temple of Amun-Ra at Karnak');
  });

  describe('the catalogue\'s merge on an equal item (#1250)', () => {
    const ITEM = 'Q9961002';
    /** The complex known by the item, and the given components' records carrying it as their item. */
    async function itemOn(...refs: string[]): Promise<void> {
      await pool.query(`UPDATE source_records SET external_id = $2 WHERE experience_id = $1`, [COMPLEX, ITEM]);
      await pool.query(
        `UPDATE source_records pr SET wikidata_items = ARRAY[$1]
          WHERE pr.whole_id = $2 AND pr.source_id = 10 AND pr.external_id = ANY($3::text[])`,
        [ITEM, THEBES, refs],
      );
    }

    it('folds a component part into the place of another kind its item names', async () => {
      await itemOn(KARNAK.ref);
      const templeId = (await parts()).find(p => p.external_ref === KARNAK.ref)!.part_id;
      const report = await joinPlacesClaimingOneItem([ITEM]);
      expect(report.merged).toMatchObject([{ qid: ITEM, survivorId: COMPLEX, foldedId: templeId, name: 'Karnak Temple Complex' }]);
      expect((await parts())[0]).toMatchObject({ external_ref: '87-001', part_id: COMPLEX });
    });

    it('folds an arrival nobody has passed into the part, the place a run would have found by its item', async () => {
      await itemOn(KARNAK.ref);
      // The complex as a gated source's run leaves it: its membership an arrival nobody has passed.
      await pool.query('DELETE FROM source_records WHERE experience_id = $1', [COMPLEX]);
      await pool.query(
        `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state)
         SELECT $1, s.kind_id, s.id, $2, 'pending' FROM experience_sources s WHERE s.name = 'Places of worship'`,
        [COMPLEX, ITEM],
      );
      const templeId = (await parts()).find(p => p.external_ref === KARNAK.ref)!.part_id;
      const report = await joinPlacesClaimingOneItem([ITEM]);
      expect(report.refused).toEqual([]);
      expect(report.merged).toMatchObject([{ qid: ITEM, survivorId: templeId, foldedId: COMPLEX, name: 'Temple of Karnak' }]);
      // The site keeps its part under the same reference, and the part now holds
      // the arrival, still waiting for a curator: the resolver's state (ADR-0143).
      expect((await parts())[0]).toMatchObject({ external_ref: '87-001', part_id: templeId });
      // Beside its record in its whole, under the component's reference, which it keeps (ADR-0198).
      const held = await pool.query<{ curation_state: string; external_id: string }>(
        `SELECT curation_state, external_id FROM source_records
          WHERE experience_id = $1 ORDER BY kind_id`, [templeId],
      );
      expect(held.rows).toEqual([
        { curation_state: 'pending', external_id: ITEM },
        { curation_state: 'auto', external_id: KARNAK.ref },
      ]);
    });

    it('takes an item two components hold for their ensemble\'s, and merges neither', async () => {
      await itemOn(KARNAK.ref, LUXOR.ref);
      const report = await joinPlacesClaimingOneItem([ITEM]);
      expect(report).toEqual({ merged: [], refused: [] });
    });

    it('joins the part with the place a curator confirms its item is, once the answer is written', async () => {
      // The complex is the item; the temple's record in the site has no item
      // yet, and the finder proposes the complex's item for it (#1272).
      await pool.query('UPDATE source_records SET external_id = $2 WHERE experience_id = $1', [COMPLEX, ITEM]);
      const templeId = (await parts()).find(p => p.external_ref === KARNAK.ref)!.part_id;
      const record = (await pool.query<{ id: number }>(
        'SELECT id FROM source_records WHERE experience_id = $1 AND source_id = 10 AND whole_id = $2', [templeId, THEBES],
      )).rows[0].id;
      await pool.query(
        `INSERT INTO experience_component_item_proposals (record_id, wikidata_item, item_label, distance_m, name_similarity, exact, basis)
         VALUES ($1, $2, 'Karnak', 5, 1, true, 'near')`, [record, ITEM],
      );

      const outcome = await answerComponentItemsUnderLock(THEBES, adminId, null, [{ recordId: record, item: ITEM, answer: 'accepted' }], new Map());

      expect(outcome.result).toMatchObject({ accepted: 1 });
      expect((await parts())[0]).toMatchObject({ external_ref: '87-001', part_id: COMPLEX });
      // The part whose outline is read next is the place that kept its id, not the one that folded (#3293).
      expect(outcome.parts).toEqual([COMPLEX]);
    });
  });

  describe('a kind separated off a part (ADR-0213 decision 6)', () => {
    const ITEM = 'Q9961003';
    const worship = async (placeId: number) => (await pool.query<{ id: number }>(
      `SELECT m.id FROM source_records m JOIN experience_sources s ON s.id = m.source_id
        WHERE m.experience_id = $1 AND s.name = 'Places of worship'`, [placeId],
    )).rows[0]?.id;
    /** What a place holds: its name and its kinds' sources. */
    const holds = async (placeId: number) => (await pool.query<{ name: string; kinds: string[] }>(
      `SELECT e.name,
              ARRAY(SELECT s.name FROM source_records m JOIN experience_sources s ON s.id = m.source_id
                     WHERE m.experience_id = e.id AND m.kind_id IS NOT NULL ORDER BY s.name) AS kinds
         FROM experiences e WHERE e.id = $1`, [placeId],
    )).rows[0];
    const temple = async () => (await parts()).find(p => p.external_ref === KARNAK.ref)!.part_id;
    /**
     * The Temple of Karnak as a run of Places of worship leaves it when it
     * finds the part by an item the part's record carries (ADR-0143 decision
     * 3): the part holds the kind's record beside its record in the site.
     * The item named another temple, a kilometre off.
     */
    async function joinedByItem(): Promise<{ templeId: number; membership: number }> {
      const templeId = await temple();
      await pool.query(
        `UPDATE source_records SET wikidata_items = ARRAY[$1] WHERE experience_id = $2 AND source_id = 10`, [ITEM, templeId],
      );
      const membership = (await pool.query<{ id: number }>(
        `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at,
                                     reported_name, reported_location)
         SELECT $1, s.kind_id, s.id, $2, 'auto', NOW(), 'Temple of Ptah', ST_SetSRID(ST_MakePoint(32.6660, 25.7200), 4326)
           FROM experience_sources s WHERE s.name = 'Places of worship' RETURNING id`,
        [templeId, ITEM],
      )).rows[0].id;
      // While it holds a kind the part names and places itself (#1250).
      await pool.query(
        `UPDATE experiences SET name = 'Temple of Ptah', location = ST_SetSRID(ST_MakePoint(32.6660, 25.7200), 4326) WHERE id = $1`,
        [templeId],
      );
      return { templeId, membership };
    }

    it('takes the part\'s only kind to a place of its own, and the site keeps its part, named and placed for its line', async () => {
      const { templeId, membership } = await joinedByItem();

      const { result, refusal } = await separateMembership({ placeId: templeId, membershipId: membership, separatedBy: adminId });

      expect(refusal).toBeUndefined();
      expect((await parts()).map(p => [p.external_ref, p.part_id === templeId])).toEqual([['87-001', true], ['87-002', false]]);
      expect(await holds(templeId)).toMatchObject({ name: 'Temple of Karnak', kinds: [] });
      expect(await holds(result!.separatedId)).toMatchObject({ name: 'Temple of Ptah', kinds: ['Places of worship'] });
      expect(await worship(result!.separatedId)).toBe(membership);
      const at = await pool.query<{ id: number; lon: number }>(
        'SELECT id, ST_X(location) AS lon FROM experiences WHERE id = ANY($1::int[]) ORDER BY id', [[templeId, result!.separatedId]],
      );
      expect(at.rows).toEqual([{ id: templeId, lon: KARNAK.lon }, { id: result!.separatedId, lon: 32.666 }]);
      // The new place is no part of the site: the relation is the record's, which stayed.
      const relations = await pool.query('SELECT 1 FROM experience_parts WHERE part_id = $1', [result!.separatedId]);
      expect(relations.rowCount).toBe(0);
    });

    it('keeps the two apart: the item names the new place alone, and the join leaves the part alone', async () => {
      const { templeId, membership } = await joinedByItem();
      const { result } = await separateMembership({ placeId: templeId, membershipId: membership, separatedBy: adminId });

      const registry = await pool.query<{ experience_id: number; identifies: boolean }>(
        `SELECT experience_id, identifies FROM place_identifiers
          WHERE scheme = 'wikidata' AND value = $1 ORDER BY identifies`, [ITEM],
      );
      expect(registry.rows).toEqual([
        { experience_id: templeId, identifies: false }, { experience_id: result!.separatedId, identifies: true },
      ]);
      expect(await joinPlacesClaimingOneItem([ITEM])).toEqual({ merged: [], refused: [] });
    });

    it('leaves a part the site\'s run writes like any other: renamed by the list, and no new part', async () => {
      const { templeId, membership } = await joinedByItem();
      await separateMembership({ placeId: templeId, membershipId: membership, separatedBy: adminId });

      await writeComponentLines(THEBES, [{ ...KARNAK, name: 'Temple of Amun-Ra at Karnak' }, LUXOR], run);

      expect((await parts()).map(p => [p.external_ref, p.part_id === templeId, p.name])).toEqual([
        ['87-001', true, 'Temple of Amun-Ra at Karnak'], ['87-002', false, 'Luxor Temple'],
      ]);
    });

    it('is undone by merging the two again, the part holding its kind and its record', async () => {
      const { templeId, membership } = await joinedByItem();
      const { result } = await separateMembership({ placeId: templeId, membershipId: membership, separatedBy: adminId });

      const undone = await undoSeparation(result!.separationId, adminId);

      expect(undone.refusal).toBeUndefined();
      expect(await worship(templeId)).toBe(membership);
      expect((await parts())[0]).toMatchObject({ external_ref: '87-001', part_id: templeId });
    });

    it('separates a kind a merge brought onto the part, the part keeping its line and its record (#2652)', async () => {
      await mergeKarnak();
      const membership = await worship(COMPLEX);

      const outcome = await separateMembership({ placeId: COMPLEX, membershipId: membership, separatedBy: adminId });

      expect(outcome.refusal).toBeUndefined();
      expect((await parts())[0]).toMatchObject({ external_ref: '87-001', part_id: COMPLEX });
      expect((await holds(COMPLEX)).kinds).toEqual([]);
      expect(await worship(outcome.result!.separatedId)).toBe(membership);
    });

    it('still refuses the only kind of a place that is no component of a site', async () => {
      const outcome = await separateMembership({ placeId: COMPLEX, membershipId: await worship(COMPLEX), separatedBy: adminId });
      expect(outcome.refusal).toMatchObject({ status: 409, error: expect.stringContaining('only kind') });
    });
  });
});
