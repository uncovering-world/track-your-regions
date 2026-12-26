import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { pool } from '../../db/index.js';
import { lockIdentifiedPlace, lockSourcedExperience } from '../../db/experienceWriter.js';
import { separateMembership, undoSeparation } from './membershipSeparation.js';
import { joinPlacesClaimingOneItem } from './equalItemMerges.js';
import { mergePlaces, undoMerge } from './placeMerge.js';

/**
 * A curator separating one kind's membership of a place into a place of its
 * own (ADR-0144, #1885), executed against PostgreSQL.
 *
 * The fixture is the Pantheon as one place of Places of worship and
 * Archaeology on one Wikidata item (Q99309). The two memberships both place
 * one work; Archaeology's view of the place is the portico's coordinate. One
 * traveller marked the place visited. Ids are the fixture's own, deleted
 * before and after.
 */

const PANTHEON = 9710;
/** A place another source brought on the same item, for a merge and for a join after the separation. */
const OTHER = 9712;
const QID = 'Q9710001';
const WORK_QID = 'Q9710-separation-fixture-work';
const TRAVELLER = '00000000-0000-4000-8000-000000009710';
const CURATOR = '00000000-0000-4000-8000-000000009711';
const NAME = 'Pantheon (separation fixture)';

let travellerId = 0;
let curatorId = 0;
let worshipMembership = 0;
let siteMembership = 0;
let worshipSource = 0;
let archaeologySource = 0;

async function clear(): Promise<void> {
  const places = (await pool.query<{ id: number }>('SELECT id FROM experiences WHERE name = $1', [NAME])).rows.map(row => row.id);
  await pool.query('DELETE FROM experience_separations WHERE original_id = ANY($1) OR separated_id = ANY($1)', [places]);
  await pool.query('DELETE FROM experience_merges WHERE survivor_id = ANY($1) OR folded_id = ANY($1)', [places]);
  await pool.query('DELETE FROM place_identifier_verdicts WHERE experience_id = ANY($1)', [places]);
  await pool.query('UPDATE experiences SET merged_into_id = NULL WHERE id = ANY($1)', [places]);
  await pool.query('DELETE FROM experience_curation_log WHERE experience_id = ANY($1)', [places]);
  await pool.query('DELETE FROM experiences WHERE id = ANY($1)', [places]);
  await pool.query('DELETE FROM treasures WHERE external_id = $1', [WORK_QID]);
  await pool.query('DELETE FROM users WHERE uuid = ANY($1::text[])', [[TRAVELLER, CURATOR]]);
}

const membershipOf = async (source: string): Promise<number> => (await pool.query<{ id: number }>(
  `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at,
                                            reported_name)
   SELECT $1, s.kind_id, s.id, $2, 'auto', NOW(), $4 FROM experience_sources s WHERE s.name = $3 RETURNING id`,
  // UNESCO knows the place by its number, every other source by the item.
  [PANTHEON, source === 'UNESCO World Heritage Sites' ? '9710' : QID, source, NAME],
)).rows[0].id;

beforeEach(async () => {
  await clear();
  const users = await pool.query<{ id: number }>(
    `INSERT INTO users (uuid, display_name, role) VALUES ($1, 'A traveller', 'user'), ($2, 'A curator', 'curator') RETURNING id`,
    [TRAVELLER, CURATOR],
  );
  [travellerId, curatorId] = users.rows.map(row => row.id);
  const sources = (await pool.query<{ id: number; name: string }>(
    `SELECT id, name FROM experience_sources WHERE name = ANY($1::text[])`, [['Places of worship', 'Archaeology']],
  )).rows;
  worshipSource = sources.find(s => s.name === 'Places of worship')!.id;
  archaeologySource = sources.find(s => s.name === 'Archaeology')!.id;
  await pool.query(
    `INSERT INTO experiences (id, name, location)
     VALUES ($1, $2, ST_SetSRID(ST_MakePoint(12.4768, 41.8986), 4326))`,
    [PANTHEON, NAME],
  );
  worshipMembership = await membershipOf('Places of worship');
  siteMembership = await membershipOf('Archaeology');
  // Archaeology's view of the place is the portico, 8 m west of the rotunda (#2652).
  await pool.query(
    'UPDATE source_records SET reported_location = ST_SetSRID(ST_MakePoint(12.4767, 41.8986), 4326) WHERE id = $1',
    [siteMembership],
  );
  const work = await pool.query<{ id: number }>(
    `INSERT INTO treasures (external_id, name, treasure_type) VALUES ($1, 'Pantheon dome', 'artwork') RETURNING id`, [WORK_QID],
  );
  const link = await pool.query<{ id: number }>(
    'INSERT INTO experience_treasures (experience_id, treasure_id) VALUES ($1, $2) RETURNING id', [PANTHEON, work.rows[0].id],
  );
  for (const membership of [worshipMembership, siteMembership]) {
    await pool.query("INSERT INTO experience_treasure_placements (link_id, membership_id, evidence) VALUES ($1, $2, 'statement')", [link.rows[0].id, membership]);
  }
  await pool.query(
    `INSERT INTO user_visits (user_id, experience_id, marked_at, notes) VALUES ($1, $2, '2019-08-10', 'The oculus at noon')`,
    [travellerId, PANTHEON],
  );
});

/** A place of `source` on the same item. */
async function otherPlace(source: string): Promise<number> {
  await pool.query(
    `INSERT INTO experiences (id, name, location) VALUES ($1, $2, ST_SetSRID(ST_MakePoint(12.4768, 41.8986), 4326))`,
    [OTHER, NAME],
  );
  const membership = (await pool.query<{ id: number }>(
    `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at)
     SELECT $1, s.kind_id, s.id, $2, 'auto', NOW() FROM experience_sources s WHERE s.name = $3 RETURNING id`,
    [OTHER, QID, source],
  )).rows[0].id;
  return membership;
}

afterAll(async () => {
  await clear();
  await pool.end();
});

/** How a registry row holds its value: identifying, referring (claimed), or mentioned (carried, not claimed). */
function holding(row: { identifies: boolean; claims_identity: boolean }): string {
  if (row.identifies) return 'identifies';
  return row.claims_identity ? 'refers' : 'mentions';
}

/** What the registry holds of the item on each place, in the order the ids are given; a place with no row is left out. */
const held = async (...ids: number[]) => {
  const rows = (await pool.query<{ experience_id: number; identifies: boolean; claims_identity: boolean }>(
    `SELECT experience_id, identifies, claims_identity FROM place_identifiers
      WHERE scheme = 'wikidata' AND value = $1 AND experience_id = ANY($2::int[])`, [QID, ids],
  )).rows;
  return ids.flatMap(id => rows.filter(row => row.experience_id === id).map(row => `${id}:${holding(row)}`));
};

/** The source and the id each of the place's kind records knows it by, in source order. */
const recordsOf = async (id: number) => (await pool.query<{ source_id: number; external_id: string }>(
  'SELECT source_id, external_id FROM source_records WHERE experience_id = $1 AND kind_id IS NOT NULL ORDER BY source_id', [id],
)).rows;

describe('a separation of one kind into a place of its own (ADR-0144)', () => {
  it("carries what is accepted of the kind's source with its record (ADR-0287)", async () => {
    // Archaeology's new name waits for a curator; the one before it is accepted.
    await pool.query("UPDATE source_records SET reported_name = 'Pantheon (portico)', accepted_name = $2 WHERE id = $1", [siteMembership, NAME]);
    const { result } = await separateMembership({ placeId: PANTHEON, membershipId: siteMembership, separatedBy: curatorId });
    const { rows } = await pool.query('SELECT experience_id, reported_name, accepted_name FROM source_records WHERE id = $1', [siteMembership]);
    expect(rows).toEqual([{ experience_id: result!.separatedId, reported_name: 'Pantheon (portico)', accepted_name: NAME }]);
    await pool.query('UPDATE experiences SET name = $2 WHERE id = $1', [result!.separatedId, NAME]);
  });

  it('takes the membership, what it alone places, and a copy of what both place, standing at its view; the visit stays and its traveller is asked', async () => {
    const outcome = await separateMembership({ placeId: PANTHEON, membershipId: siteMembership, separatedBy: curatorId });
    expect(outcome.refusal).toBeUndefined();
    const { separatedId } = outcome.result!;

    const kinds = await pool.query<{ id: number; experience_id: number }>(
      'SELECT id, experience_id FROM source_records WHERE id = ANY($1) ORDER BY id', [[worshipMembership, siteMembership]],
    );
    expect(kinds.rows).toEqual([{ id: worshipMembership, experience_id: PANTHEON }, { id: siteMembership, experience_id: separatedId }]);

    // The new place stands where its record says, and the original keeps its coordinate.
    const at = await pool.query<{ id: number; lon: number }>(
      'SELECT id, ST_X(location) AS lon FROM experiences WHERE id = ANY($1::int[]) ORDER BY id = $2 DESC',
      [[PANTHEON, separatedId], PANTHEON],
    );
    expect(at.rows).toEqual([{ id: PANTHEON, lon: 12.4768 }, { id: separatedId, lon: 12.4767 }]);

    const links = await pool.query<{ experience_id: number; placed_by: number[] }>(
      `SELECT t.experience_id, array_agg(p.membership_id) AS placed_by
         FROM experience_treasures t JOIN experience_treasure_placements p ON p.link_id = t.id
        WHERE t.experience_id = ANY($1) GROUP BY t.id ORDER BY t.experience_id = $2 DESC`,
      [[PANTHEON, separatedId], PANTHEON],
    );
    expect(links.rows).toEqual([
      { experience_id: PANTHEON, placed_by: [worshipMembership] },
      { experience_id: separatedId, placed_by: [siteMembership] },
    ]);

    const visits = await pool.query('SELECT experience_id FROM user_visits WHERE user_id = $1', [travellerId]);
    expect(visits.rows).toEqual([{ experience_id: PANTHEON }]);
    const asked = await pool.query('SELECT user_id, answer FROM separated_visit_questions WHERE separation_id = $1', [outcome.result!.separationId]);
    expect(asked.rows).toEqual([{ user_id: travellerId, answer: null }]);

    // The new place is found by the membership's own id; the original by the record it keeps.
    expect(await recordsOf(separatedId)).toEqual([{ source_id: archaeologySource, external_id: QID }]);
    expect(await recordsOf(PANTHEON)).toEqual([{ source_id: worshipSource, external_id: QID }]);
    const log = await pool.query<{ experience_id: number; details: Record<string, unknown> }>(
      "SELECT experience_id, details FROM experience_curation_log WHERE action = 'separated' AND curator_id = $1",
      [curatorId],
    );

    expect(log.rows.map(row => row.experience_id).sort()).toEqual([PANTHEON, separatedId].sort());
    expect(log.rows[0].details).toMatchObject({ kind: 'Archaeology', identifier: `wikidata:${QID}`, verdictWritten: true });
  });

  it('writes the curator\'s word on the original, so the item identifies the new place and the join leaves the two apart', async () => {
    const { result } = await separateMembership({ placeId: PANTHEON, membershipId: siteMembership, separatedBy: curatorId });
    const separatedId = result!.separatedId;

    // Both memberships carried the item: the original still claimed it, and
    // the separation said it only refers to the original (ADR-0144 decision 4).
    expect(await held(PANTHEON, separatedId)).toEqual([`${PANTHEON}:mentions`, `${separatedId}:identifies`]);
    const verdict = await pool.query('SELECT verdict, curator_id FROM place_identifier_verdicts WHERE experience_id = $1 AND value = $2', [PANTHEON, QID]);
    expect(verdict.rows).toEqual([{ verdict: 'refers', curator_id: curatorId }]);
    const recorded = await pool.query('SELECT scheme, value, verdict_written FROM experience_separations WHERE id = $1', [result!.separationId]);
    expect(recorded.rows).toEqual([{ scheme: 'wikidata', value: QID, verdict_written: true }]);

    const report = await joinPlacesClaimingOneItem([QID]);
    expect(report).toEqual({ merged: [], refused: [] });
  });

  it('is where the item\'s runs find the place afterwards: the separated source by its membership, another source by the item', async () => {
    const { result } = await separateMembership({ placeId: PANTHEON, membershipId: siteMembership, separatedBy: curatorId });
    const separatedId = result!.separatedId;
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      expect((await lockSourcedExperience(client, archaeologySource, QID))?.id).toBe(separatedId);
      const museums = (await client.query<{ id: number }>(`SELECT id FROM experience_sources WHERE name = 'Art Museums'`)).rows[0].id;
      expect((await lockIdentifiedPlace(client, museums, [QID]))?.id).toBe(separatedId);
      await client.query('ROLLBACK');
    } finally {
      client.release();
    }
  });

  it('joins a third source on the item to the new place, never to the original', async () => {
    const { result } = await separateMembership({ placeId: PANTHEON, membershipId: siteMembership, separatedBy: curatorId });
    await otherPlace('Art Museums');
    const report = await joinPlacesClaimingOneItem([QID]);
    expect(report.merged).toHaveLength(1);
    expect([report.merged[0].survivorId, report.merged[0].foldedId].sort()).toEqual([OTHER, result!.separatedId].sort());
    const original = await pool.query('SELECT merged_into_id FROM experiences WHERE id = $1', [PANTHEON]);
    expect(original.rows).toEqual([{ merged_into_id: null }]);
  });

  it('separates the kind that brought the place too: each place keeps the records it holds', async () => {
    const outcome = await separateMembership({ placeId: PANTHEON, membershipId: worshipMembership, separatedBy: curatorId });
    expect(outcome.refusal).toBeUndefined();
    expect(await recordsOf(PANTHEON)).toEqual([{ source_id: archaeologySource, external_id: QID }]);
    expect(await recordsOf(outcome.result!.separatedId)).toEqual([{ source_id: worshipSource, external_id: QID }]);
  });

  it('refuses to undo a merge whose kind was separated since, which would strand the folded place', async () => {
    const brought = await otherPlace('Art Museums');
    const merge = await mergePlaces({ survivorId: PANTHEON, foldedId: OTHER, mergedBy: curatorId, reason: 'curator' });
    expect(merge.refusal).toBeUndefined();
    const separation = await separateMembership({ placeId: PANTHEON, membershipId: brought, separatedBy: curatorId });
    expect(separation.refusal).toBeUndefined();
    const undo = await undoMerge(merge.result!.mergeId, curatorId);
    expect(undo.refusal).toMatchObject({ status: 409 });
    const folded = await pool.query('SELECT merged_into_id FROM experiences WHERE id = $1', [OTHER]);
    expect(folded.rows).toEqual([{ merged_into_id: PANTHEON }]);
    // The membership the merge brought is the new place's, where its run finds it.
    const museums = (await pool.query<{ id: number }>(`SELECT id FROM experience_sources WHERE name = 'Art Museums'`)).rows[0].id;
    expect(await recordsOf(separation.result!.separatedId)).toEqual([{ source_id: museums, external_id: QID }]);
  });

  it('separates the same kind again after an undo: the folded place stays folded, the new one is a place of its own', async () => {
    const first = await separateMembership({ placeId: PANTHEON, membershipId: worshipMembership, separatedBy: curatorId });
    expect((await undoSeparation(first.result!.separationId, curatorId)).refusal).toBeUndefined();
    const again = await separateMembership({ placeId: PANTHEON, membershipId: worshipMembership, separatedBy: curatorId });
    expect(again.refusal).toBeUndefined();
    expect(again.result!.separatedId).not.toBe(first.result!.separatedId);
    expect(await recordsOf(again.result!.separatedId)).toEqual([{ source_id: worshipSource, external_id: QID }]);
    expect(await held(PANTHEON, again.result!.separatedId)).toEqual([`${PANTHEON}:mentions`, `${again.result!.separatedId}:identifies`]);
  });

  /** The Archaeology run's outline of the site, on its record, with what OpenStreetMap said about it. */
  async function drawSiteOutline(): Promise<void> {
    await pool.query(
      `INSERT INTO record_geometries (record_id, experience_id, role, geom, object_refs, door, read_at)
       VALUES ($2, $1, 'outline',
               ST_Multi(ST_GeomFromText('POLYGON((12.476 41.898, 12.477 41.898, 12.477 41.899, 12.476 41.899, 12.476 41.898))', 4326)),
               '{way/1}', 'local', now())`,
      [PANTHEON, siteMembership],
    );
    await pool.query(
      `UPDATE experiences SET metadata = COALESCE(metadata, '{}'::jsonb) || '{"osm": {"extentFrom": "way/1"}}'::jsonb WHERE id = $1`,
      [PANTHEON],
    );
  }

  it("takes the outline with the membership whose source drew it, and leaves the original none (ADR-0146)", async () => {
    // The Archaeology run's outline of the site, which its membership carries away.
    await drawSiteOutline();
    const { result } = await separateMembership({ placeId: PANTHEON, membershipId: siteMembership, separatedBy: curatorId });
    const outlines = (await pool.query<{ id: number; drawn: boolean; owner: number | null }>(
      `SELECT e.id, e.boundary IS NOT NULL AS drawn, r.source_id AS owner
         FROM experiences e
         LEFT JOIN record_geometries g ON g.id = e.boundary_view_id
         LEFT JOIN source_records r ON r.id = g.record_id
        WHERE e.id = ANY($1::int[]) ORDER BY e.id`,
      [[PANTHEON, result!.separatedId]],
    )).rows;
    expect(outlines.find(row => row.id === PANTHEON)).toEqual({ id: PANTHEON, drawn: false, owner: null });
    expect(outlines.find(row => row.id === result!.separatedId))
      .toEqual({ id: result!.separatedId, drawn: true, owner: archaeologySource });
    // What OpenStreetMap said about the outline goes with it.
    const osm = (await pool.query<{ id: number; osm: unknown }>(
      "SELECT id, metadata -> 'osm' AS osm FROM experiences WHERE id = ANY($1::int[])", [[PANTHEON, result!.separatedId]],
    )).rows;
    expect(osm.find(row => row.id === PANTHEON)?.osm).toBeNull();
    expect(osm.find(row => row.id === result!.separatedId)?.osm).toEqual({ extentFrom: 'way/1' });
  });

  it("leaves UNESCO's text with the place a kind other than UNESCO's is separated from (ADR-0149)", async () => {
    await pool.query(
      `UPDATE experiences SET description = 'UNESCO paragraph', metadata = '{"unesco": {"dataset": "whc001"}, "descriptionAdaptedFrom": "unesco"}'
        WHERE id = $1`,
      [PANTHEON],
    );
    const { result } = await separateMembership({ placeId: PANTHEON, membershipId: siteMembership, separatedBy: curatorId });

    const rows = await pool.query<{ id: number; description: string | null; marked: boolean; adapted: boolean }>(
      `SELECT id, description, metadata ? 'unesco' AS marked, metadata ? 'descriptionAdaptedFrom' AS adapted
         FROM experiences WHERE id = ANY($1) ORDER BY id = $2 DESC`,
      [[PANTHEON, result!.separatedId], PANTHEON],
    );
    expect(rows.rows.map(({ id: _id, ...row }) => row)).toEqual([
      { description: 'UNESCO paragraph', marked: true, adapted: true },
      { description: null, marked: false, adapted: false },
    ]);
  });

  it("takes UNESCO's text with UNESCO's membership, and brings it back on the undo (ADR-0149)", async () => {
    const unescoMembership = await membershipOf('UNESCO World Heritage Sites');
    await pool.query(
      `UPDATE experiences SET description = 'A curator''s edit of UNESCO''s paragraph', curated_fields = '{description}',
              metadata = '{"unesco": {"dataset": "whc001"}, "descriptionAdaptedFrom": "unesco"}'
        WHERE id = $1`,
      [PANTHEON],
    );
    const textOf = async (id: number) => (await pool.query<{ description: string | null; claimed: boolean; marked: boolean; adapted: boolean }>(
      `SELECT description, ('description' = ANY(curated_fields)) AS claimed, metadata ? 'unesco' AS marked,
              metadata ? 'descriptionAdaptedFrom' AS adapted FROM experiences WHERE id = $1`,
      [id],
    )).rows[0];
    const edit = { description: "A curator's edit of UNESCO's paragraph", claimed: true, marked: true, adapted: true };
    const none = { description: null, claimed: false, marked: false, adapted: false };

    const { result } = await separateMembership({ placeId: PANTHEON, membershipId: unescoMembership, separatedBy: curatorId });
    expect(await textOf(result!.separatedId)).toEqual(edit);
    expect(await textOf(PANTHEON)).toEqual(none);

    const undone = await undoSeparation(result!.separationId, curatorId);
    expect(undone.refusal).toBeUndefined();
    expect(await textOf(PANTHEON)).toEqual(edit);

    expect((await undoMerge(undone.result!.mergeId, curatorId)).refusal).toBeUndefined();
    expect(await textOf(PANTHEON)).toEqual(none);
    expect(await textOf(result!.separatedId)).toEqual(edit);
  });

  it("refuses a World Heritage site's only kind, its record of its own list line being no kind (ADR-0200)", async () => {
    const unescoMembership = await membershipOf('UNESCO World Heritage Sites');
    await pool.query('DELETE FROM source_records WHERE id = ANY($1::int[])', [[worshipMembership, siteMembership]]);
    await pool.query(
      `INSERT INTO source_records (experience_id, whole_id, source_id, external_id) VALUES ($1, $1, 10, '9710-001')`,
      [PANTHEON],
    );

    const outcome = await separateMembership({ placeId: PANTHEON, membershipId: unescoMembership, separatedBy: curatorId });
    expect(outcome.refusal).toMatchObject({ status: 409, error: expect.stringContaining('only kind') });
    const records = await pool.query('SELECT 1 FROM source_records WHERE experience_id = $1', [PANTHEON]);
    expect(records.rowCount).toBe(2);
  });

  it("takes the site's record of its own list line with UNESCO's membership, and brings it back on the undo (ADR-0200)", async () => {
    const unescoMembership = await membershipOf('UNESCO World Heritage Sites');
    await pool.query(
      `INSERT INTO source_records (experience_id, whole_id, source_id, external_id, wikidata_items, curated_fields)
       VALUES ($1, $1, 10, '9710-001', ARRAY['Q9710002'], '{wikidata_items}')`,
      [PANTHEON],
    );
    const lineOf = async () => (await pool.query<{ experience_id: number; whole_id: number; items: string[]; claims: string[] }>(
      `SELECT experience_id, whole_id, wikidata_items AS items, curated_fields AS claims FROM source_records
        WHERE source_id = 10 AND external_id = '9710-001'`,
    )).rows;

    const { result } = await separateMembership({ placeId: PANTHEON, membershipId: unescoMembership, separatedBy: curatorId });
    const separated = result!.separatedId;
    expect(await lineOf()).toEqual([{ experience_id: separated, whole_id: separated, items: ['Q9710002'], claims: ['wikidata_items'] }]);

    const undone = await undoSeparation(result!.separationId, curatorId);
    expect(undone.refusal).toBeUndefined();
    expect(await lineOf()).toEqual([{ experience_id: PANTHEON, whole_id: PANTHEON, items: ['Q9710002'], claims: ['wikidata_items'] }]);
  });

  it("keeps a curator's own description on the original when UNESCO's membership leaves (ADR-0149)", async () => {
    const unescoMembership = await membershipOf('UNESCO World Heritage Sites');
    await pool.query(
      `UPDATE experiences SET description = 'A curator''s own paragraph', curated_fields = '{description}',
              metadata = '{"unesco": {"dataset": "whc001"}}' WHERE id = $1`,
      [PANTHEON],
    );
    const { result } = await separateMembership({ placeId: PANTHEON, membershipId: unescoMembership, separatedBy: curatorId });
    const rows = await pool.query<{ id: number; description: string | null; claimed: boolean }>(
      `SELECT id, description, ('description' = ANY(curated_fields)) AS claimed
         FROM experiences WHERE id = ANY($1) ORDER BY id = $2 DESC`,
      [[PANTHEON, result!.separatedId], PANTHEON],
    );
    expect(rows.rows.map(({ id: _id, ...row }) => row)).toEqual([
      { description: "A curator's own paragraph", claimed: true },
      { description: null, claimed: false },
    ]);
  });

  it("copies what OpenStreetMap said only to a place that takes the outline (ADR-0146)", async () => {
    await drawSiteOutline();
    // The worship membership leaves; the Archaeology outline and its note stay.
    const { result } = await separateMembership({ placeId: PANTHEON, membershipId: worshipMembership, separatedBy: curatorId });
    const rows = (await pool.query<{ id: number; osm: unknown; drawn: boolean }>(
      "SELECT id, metadata -> 'osm' AS osm, boundary IS NOT NULL AS drawn FROM experiences WHERE id = ANY($1::int[])",
      [[PANTHEON, result!.separatedId]],
    )).rows;
    expect(rows.find(row => row.id === PANTHEON)).toMatchObject({ osm: { extentFrom: 'way/1' }, drawn: true });
    expect(rows.find(row => row.id === result!.separatedId)).toMatchObject({ osm: null, drawn: false });
  });

  it("leaves what OpenStreetMap said with the outline it names, though the leaving membership holds an outline of its own", async () => {
    await drawSiteOutline();
    // The note's verdict object is the one the leaving outline was read from; its extent is the other.
    await pool.query(
      `UPDATE experiences SET metadata = jsonb_set(metadata, '{osm,object}', '"way/2"') WHERE id = $1`, [PANTHEON],
    );
    // The worship membership's own outline, read from another object.
    await pool.query(
      `INSERT INTO record_geometries (record_id, experience_id, role, geom, object_refs, door, read_at)
       VALUES ($2, $1, 'outline',
               ST_Multi(ST_GeomFromText('POLYGON((12.4765 41.8985, 12.4767 41.8985, 12.4767 41.8987, 12.4765 41.8987, 12.4765 41.8985))', 4326)),
               '{way/2}', 'local', now())`,
      [PANTHEON, worshipMembership],
    );
    const { result } = await separateMembership({ placeId: PANTHEON, membershipId: worshipMembership, separatedBy: curatorId });
    const rows = (await pool.query<{ id: number; osm: unknown; drawn: boolean }>(
      "SELECT id, metadata -> 'osm' AS osm, boundary IS NOT NULL AS drawn FROM experiences WHERE id = ANY($1::int[])",
      [[PANTHEON, result!.separatedId]],
    )).rows;
    expect(rows.find(row => row.id === PANTHEON)).toMatchObject({ osm: { extentFrom: 'way/1', object: 'way/2' }, drawn: true });
    expect(rows.find(row => row.id === result!.separatedId)).toMatchObject({ osm: null, drawn: true });
  });

  it("keeps the curator's claim on a subtitle the new place copies, its view having recorded none (#2187)", async () => {
    await pool.query(`UPDATE experiences SET subtitle = 'A curator''s line', curated_fields = '{subtitle}' WHERE id = $1`, [PANTHEON]);
    await pool.query('UPDATE source_records SET reported_name = NULL WHERE id = $1', [worshipMembership]);
    const { result } = await separateMembership({ placeId: PANTHEON, membershipId: worshipMembership, separatedBy: curatorId });
    const copy = (await pool.query<{ subtitle: string | null; claimed: boolean }>(
      "SELECT subtitle, ('subtitle' = ANY(curated_fields)) AS claimed FROM experiences WHERE id = $1", [result!.separatedId],
    )).rows[0];
    expect(copy).toEqual({ subtitle: "A curator's line", claimed: true });
  });

  it.each([
    ['none of a first one', null, null], ['the one before of another', 'https://before.example/', 'https://before.example/'],
    ['it once accepted', 'https://worship.example/', 'https://worship.example/'],
  ])("gives the new place its view's article, and of a website its source reports %s, even on a view that recorded no name (#1975, #3549)", async (_what, accepted, shows) => {
    await pool.query(`UPDATE experiences SET metadata = '{"wikipediaUrl": "https://en.wikipedia.org/wiki/Pantheon,_Rome", "website": "https://dig.example/"}'::jsonb WHERE id = $1`, [PANTHEON]);
    await pool.query(
      'UPDATE source_records SET reported_name = NULL, reported_wikipedia_url = $2, reported_website = $3, accepted_website = $4 WHERE id = $1',
      [worshipMembership, 'https://en.wikipedia.org/wiki/Santa_Maria_ad_Martyres', 'https://worship.example/', accepted],
    );
    const { result } = await separateMembership({ placeId: PANTHEON, membershipId: worshipMembership, separatedBy: curatorId });
    const links = (await pool.query<{ article: string | null; website: string | null }>(
      "SELECT metadata ->> 'wikipediaUrl' AS article, metadata ->> 'website' AS website FROM experiences WHERE id = $1", [result!.separatedId],
    )).rows[0];
    expect(links).toEqual({ article: 'https://en.wikipedia.org/wiki/Santa_Maria_ad_Martyres', website: shows });
  });

  /**
   * The Pantheon made a dispersed whole of one part, as a serial site is (ADR-0210), its UNESCO
   * record's coordinate at `reported`. Answers the part.
   */
  const dispersedWhole = async (reported: { lon: number } | null): Promise<number> => {
    const unescoMembership = await membershipOf('UNESCO World Heritage Sites');
    // Archaeology gives the place no coordinate of its own here.
    await pool.query('UPDATE source_records SET reported_location = NULL WHERE id = $1', [siteMembership]);
    if (reported) {
      await pool.query(
        'UPDATE source_records SET reported_location = ST_SetSRID(ST_MakePoint($2, 41.8986), 4326) WHERE id = $1',
        [unescoMembership, reported.lon],
      );
    }
    const part = await pool.query<{ id: number }>(
      `INSERT INTO experiences (name, location)
       VALUES ($1, ST_SetSRID(ST_MakePoint(12.4770, 41.8990), 4326)) RETURNING id`, [NAME],
    );
    await pool.query(
      `INSERT INTO source_records (experience_id, whole_id, source_id, external_id) VALUES ($1, $2, 10, '9710-001')`,
      [part.rows[0].id, PANTHEON],
    );
    const shape = await pool.query('SELECT shape, location FROM experiences WHERE id = $1', [PANTHEON]);
    expect(shape.rows[0]).toEqual({ shape: 'none', location: null });
    return part.rows[0].id;
  };

  it('places a kind separated from a dispersed whole where the whole stands, its own source giving no point (ADR-0210)', async () => {
    await dispersedWhole({ lon: 12.4769 });

    const outcome = await separateMembership({ placeId: PANTHEON, membershipId: siteMembership, separatedBy: curatorId });

    expect(outcome.refusal).toBeUndefined();
    const at = await pool.query<{ lon: number; shape: string }>(
      'SELECT ST_X(location) AS lon, shape FROM experiences WHERE id = $1', [outcome.result!.separatedId],
    );
    expect(at.rows[0]).toEqual({ lon: 12.4769, shape: 'point' });
  });

  it('refuses to separate a kind from a dispersed whole where nothing gives it a point, and changes nothing', async () => {
    const part = await dispersedWhole(null);
    // Its one part stands nowhere yet either.
    await pool.query('UPDATE experiences SET location = NULL WHERE id = $1', [part]);

    const outcome = await separateMembership({ placeId: PANTHEON, membershipId: siteMembership, separatedBy: curatorId });

    expect(outcome.refusal).toMatchObject({ status: 409, error: expect.stringContaining('point to stand at') });
    const left = await pool.query('SELECT experience_id FROM source_records WHERE id = $1', [siteMembership]);
    expect(left.rows).toEqual([{ experience_id: PANTHEON }]);
  });

  it('refuses the place\'s only kind, and changes nothing', async () => {
    await separateMembership({ placeId: PANTHEON, membershipId: siteMembership, separatedBy: curatorId });
    const outcome = await separateMembership({ placeId: PANTHEON, membershipId: worshipMembership, separatedBy: curatorId });
    expect(outcome.refusal).toMatchObject({ status: 409 });
    const left = await pool.query('SELECT experience_id FROM source_records WHERE id = $1', [worshipMembership]);
    expect(left.rows).toEqual([{ experience_id: PANTHEON }]);
  });

  it('is undone by merging the two again: the word taken back, the questions withdrawn, and that merge undoable', async () => {
    const { result } = await separateMembership({ placeId: PANTHEON, membershipId: siteMembership, separatedBy: curatorId });
    const undone = await undoSeparation(result!.separationId, curatorId);
    expect(undone.refusal).toBeUndefined();

    const separated = await pool.query('SELECT merged_into_id FROM experiences WHERE id = $1', [result!.separatedId]);
    expect(separated.rows).toEqual([{ merged_into_id: PANTHEON }]);
    expect(await held(PANTHEON)).toEqual([`${PANTHEON}:identifies`]);
    const questions = await pool.query('SELECT count(*)::int AS n FROM separated_visit_questions WHERE separation_id = $1', [result!.separationId]);
    expect(questions.rows).toEqual([{ n: 0 }]);
    const row = await pool.query('SELECT undone_by, merge_id FROM experience_separations WHERE id = $1', [result!.separationId]);
    expect(row.rows).toEqual([{ undone_by: curatorId, merge_id: undone.result!.mergeId }]);
    expect((await undoSeparation(result!.separationId, curatorId)).refusal).toMatchObject({ status: 409 });

    // The undo of the undo separates them again, and keeps them apart: the
    // word is written again, the separation stands again, the question is
    // asked again, and the join leaves the two alone.
    expect((await undoMerge(undone.result!.mergeId, curatorId)).refusal).toBeUndefined();
    const apart = await pool.query('SELECT merged_into_id FROM experiences WHERE id = $1', [result!.separatedId]);
    expect(apart.rows).toEqual([{ merged_into_id: null }]);
    expect(await held(PANTHEON, result!.separatedId)).toEqual([`${PANTHEON}:mentions`, `${result!.separatedId}:identifies`]);
    const standing = await pool.query('SELECT undone_at, merge_id FROM experience_separations WHERE id = $1', [result!.separationId]);
    expect(standing.rows).toEqual([{ undone_at: null, merge_id: null }]);
    const askedAgain = await pool.query('SELECT count(*)::int AS n FROM separated_visit_questions WHERE separation_id = $1', [result!.separationId]);
    expect(askedAgain.rows).toEqual([{ n: 1 }]);
    expect(await joinPlacesClaimingOneItem([QID])).toEqual({ merged: [], refused: [] });
  });

  /** The Pantheon takes a part a curator states, the Pantheon's portico, standing 20 m north. */
  const portico = async (): Promise<void> => {
    const part = await pool.query<{ id: number }>(
      `INSERT INTO experiences (name, location) VALUES ($1, ST_SetSRID(ST_MakePoint(12.4769, 41.8988), 4326)) RETURNING id`, [NAME],
    );
    await pool.query(
      `INSERT INTO source_records (experience_id, whole_id, source_id, external_id, admission, curated_fields, curation_state, published_at)
       VALUES ($1::int, $2::int, 11, 'curator-' || $2::int || '-' || $1::int, 'admitted', ARRAY['admission']::varchar[], 'verified', NOW())`,
      [part.rows[0].id, PANTHEON],
    );
  };
  const undoneAs = async (mergeId: number) => (await pool.query<{ reason: string }>(
    'SELECT reason FROM experience_merges WHERE id = $1', [mergeId],
  )).rows[0].reason;

  it('takes a kind back into an area with parts as any place, and into a serial object as the same group (ADR-0218 decisions 13, 14)', async () => {
    const first = await separateMembership({ placeId: PANTHEON, membershipId: siteMembership, separatedBy: curatorId });
    await portico();
    expect((await pool.query('SELECT shape FROM experiences WHERE id = $1', [PANTHEON])).rows).toEqual([{ shape: 'area' }]);
    const intoArea = await undoSeparation(first.result!.separationId, curatorId);
    expect(intoArea.refusal).toBeUndefined();
    expect(await undoneAs(intoArea.result!.mergeId)).toBe('curator');

    expect((await undoMerge(intoArea.result!.mergeId, curatorId)).refusal).toBeUndefined();
    await pool.query("UPDATE experiences SET shape = 'none', shape_pinned_by = $2, shape_pinned_at = NOW() WHERE id = $1", [PANTHEON, curatorId]);
    const intoSerial = await undoSeparation(first.result!.separationId, curatorId);
    expect(intoSerial.refusal).toBeUndefined();
    expect(await undoneAs(intoSerial.result!.mergeId)).toBe('same_group');
  });

  it("takes UNESCO's membership back into a site with listed parts as the same group, though a curator pinned the site an area", async () => {
    const unescoMembership = await membershipOf('UNESCO World Heritage Sites');
    const part = (await pool.query<{ id: number }>(
      `INSERT INTO experiences (name, location) VALUES ($1, ST_SetSRID(ST_MakePoint(12.4769, 41.8988), 4326)) RETURNING id`, [NAME],
    )).rows[0].id;
    await pool.query(
      "INSERT INTO source_records (experience_id, whole_id, source_id, external_id) VALUES ($1, $2, 10, '9710-002')", [part, PANTHEON],
    );
    const { result } = await separateMembership({ placeId: PANTHEON, membershipId: unescoMembership, separatedBy: curatorId });
    await pool.query("UPDATE experiences SET shape = 'area', shape_pinned_by = $2, shape_pinned_at = NOW() WHERE id = $1", [PANTHEON, curatorId]);

    // The membership's return makes the site none whatever its pin (default_shape()): a serial object, taken back into as one.
    const undone = await undoSeparation(result!.separationId, curatorId);
    expect(undone.refusal).toBeUndefined();
    expect(await undoneAs(undone.result!.mergeId)).toBe('same_group');
  });
});
