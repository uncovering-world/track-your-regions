import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { pool } from '../../db/index.js';
import { separateMembership, undoSeparation } from './membershipSeparation.js';
import { undoMerge } from './placeMerge.js';

/**
 * What a kind alone wrote on a part of a World Heritage site, as the kind
 * leaves and comes back (#1944, ADR-0301), against PostgreSQL. The part is
 * Trelleborg in Denmark, on which Archaeology wrote what it read of the ring
 * fort of Trelleborg in Sweden: the museum's website, that it lies in ruins,
 * and, for the fixture's sake, an architect, a person commemorated and a date.
 */

const NAME = 'Trelleborg (kind content fixture)';
const SITE = 9720;
const FORT = 'Q99720001';
const CURATOR = '00000000-0000-4000-8000-000000009720';
const ARCHAEOLOGY = 5;
const WORSHIP = 4;
const WAY = 'way/595835662';

let curatorId = 0;
let part = 0;
let record = 0;

const WRITTEN = {
  names: { en: 'Trelleborg ring fort' }, tags: ['archaeology', 'site'],
  website: 'https://trelleborgsmuseer.se/en/viking-museum-trelleborgen/', item: FORT, sitelinks: 4, osm: { object: WAY, extentFrom: WAY },
  makers: ['Harald'], lines: ['commemorates'], periods: ['ruined', 'stood'],
};
const NOTHING = { names: null, tags: null, website: null, item: null, sitelinks: null, osm: null, makers: null, lines: null, periods: null };

const written = async (id: number) => (await pool.query(
  `SELECT name_local AS names, tags, metadata -> 'website' AS website, metadata -> 'wikidataQid' AS item, metadata -> 'sitelinksCount' AS sitelinks,
          metadata -> 'osm' AS osm,
          (SELECT json_agg(maker_label ORDER BY ordinal) FROM experience_makers WHERE experience_id = e.id) AS makers,
          (SELECT json_agg(line ORDER BY line) FROM experience_subject_lines WHERE experience_id = e.id) AS lines,
          (SELECT json_agg(says ORDER BY says) FROM place_periods WHERE experience_id = e.id AND kind_id IS NULL) AS periods
     FROM experiences e WHERE id = $1`, [id],
)).rows[0];
/** What each place shows by the order of its sources, which this is none of. */
const shown = async (id: number) => (await pool.query(
  `SELECT subtitle, image_url, metadata -> 'imageCredit' AS credit, metadata ->> 'wikipediaUrl' AS article FROM experiences WHERE id = $1`, [id],
)).rows[0];

async function clear(): Promise<void> {
  const places = (await pool.query<{ id: number }>('SELECT id FROM experiences WHERE name = $1 OR id = $2', [NAME, SITE])).rows.map(row => row.id);
  await pool.query('DELETE FROM experience_separations WHERE original_id = ANY($1) OR separated_id = ANY($1)', [places]);
  await pool.query('DELETE FROM experience_merges WHERE survivor_id = ANY($1) OR folded_id = ANY($1)', [places]);
  await pool.query('UPDATE experiences SET merged_into_id = NULL WHERE id = ANY($1)', [places]);
  await pool.query('DELETE FROM experience_curation_log WHERE experience_id = ANY($1)', [places]);
  await pool.query('DELETE FROM experiences WHERE id = ANY($1)', [places]);
  await pool.query('DELETE FROM users WHERE uuid = $1', [CURATOR]);
}

const kindRecord = async (sourceId: number, item: string, website: string | null = null, makers: string | null = null) => (await pool.query<{ id: number }>(
  `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at, reported_name, reported_location,
                               reported_website, accepted_website, reported_makers, accepted_makers)
   SELECT $1, s.kind_id, s.id, $2, 'auto', NOW(), $3, ST_SetSRID(ST_MakePoint(13.1475, 55.3764), 4326), $5, $5, $6::jsonb, $6::jsonb FROM experience_sources s WHERE s.id = $4 RETURNING id`,
  [part, item, NAME, sourceId, website, makers],
)).rows[0].id;

beforeEach(async () => {
  await clear();
  curatorId = (await pool.query<{ id: number }>(
    "INSERT INTO users (uuid, display_name, role) VALUES ($1, 'A curator', 'curator') RETURNING id", [CURATOR],
  )).rows[0].id;
  await pool.query("INSERT INTO experiences (id, name, location) VALUES ($1, 'Viking-Age Ring Fortresses', ST_SetSRID(ST_MakePoint(10, 56), 4326))", [SITE]);
  part = (await pool.query<{ id: number }>(
    `INSERT INTO experiences (name, location, name_local, tags, subtitle, image_url, metadata)
     VALUES ($1, ST_SetSRID(ST_MakePoint(11.2653, 55.3941), 4326), $2, $3, 'viking age ring fort',
             'https://commons.wikimedia.org/wiki/Special:FilePath/Trelleborg.jpg', $4) RETURNING id`,
    [NAME, WRITTEN.names, JSON.stringify(WRITTEN.tags), {
      website: WRITTEN.website, wikidataQid: FORT, sitelinksCount: 4, osm: WRITTEN.osm, markerObject: 'node/1',
      imageCredit: { author: 'A photographer' }, wikipediaUrl: 'https://sv.wikipedia.org/wiki/Trelleborgen',
    }],
  )).rows[0].id;
  await pool.query(
    `INSERT INTO source_records (experience_id, whole_id, source_id, external_id, reported_name, reported_location, curation_state, published_at)
     VALUES ($1, $2, 10, '9720-004', $3, ST_SetSRID(ST_MakePoint(11.2653, 55.3941), 4326), 'auto', NOW())`, [part, SITE, NAME],
  );
  record = await kindRecord(ARCHAEOLOGY, FORT, WRITTEN.website, JSON.stringify([{ label: 'Harald', role: 'architect' }]));
  await pool.query(
    `INSERT INTO record_geometries (record_id, experience_id, role, geom, object_refs, door, read_at)
     VALUES ($1, $2, 'outline', ST_Multi(ST_Buffer(ST_SetSRID(ST_MakePoint(13.1475, 55.3764), 4326)::geography, 60)::geometry), ARRAY[$3], 'local', NOW())`, [record, part, WAY],
  );
  await pool.query("INSERT INTO experience_subject_lines (experience_id, line, via) VALUES ($1, 'commemorates', 'commemorates')", [part]);
  await pool.query(
    `INSERT INTO experience_subjects (experience_id, line, ordinal, item, label, source_id, read_from) VALUES ($1, 'commemorates', 0, 'Q99720002', 'Sweyn', $2, 'category')`,
    [part, ARCHAEOLOGY],
  );
  await pool.query(
    `INSERT INTO place_periods (experience_id, says, ordinal, from_year, source_id) VALUES ($1, 'stood', 1, 980, $2), ($1, 'ruined', 1, NULL, $2)`, [part, ARCHAEOLOGY],
  );
});
afterAll(async () => {
  await clear();
  await pool.end();
});

const separate = async (by: 'a curator' | 'the catalogue' = 'a curator') => {
  const { result, refusal } = await separateMembership({
    placeId: part, membershipId: record, ...(by === 'a curator' ? { separatedBy: curatorId } : {
      separatedBy: null, catalogue: { also: [], siteId: SITE, stillApart: async () => true, within: async () => true },
    }),
  });
  expect(refusal).toBeUndefined();
  return result!;
};

describe("a part of a World Heritage site that a kind leaves", () => {
  it('starts as Archaeology wrote it', async () => {
    expect(await written(part)).toEqual(WRITTEN);
  });

  it.each(['a curator', 'the catalogue'] as const)('loses what its last kind alone wrote to the new place, by the separation of %s', async (by) => {
    const before = await shown(part);
    const { separatedId } = await separate(by);
    expect(await written(part)).toEqual(NOTHING);
    expect(await written(separatedId)).toEqual(WRITTEN);
    // What its sources' order shows is not the separation's to clear, nor what another source's run wrote.
    expect(await shown(part)).toEqual(before);
    expect((await pool.query("SELECT metadata ->> 'markerObject' AS object FROM experiences WHERE id = $1", [part])).rows).toEqual([{ object: 'node/1' }]);
  });

  it('keeps everything while it holds another kind, whose next run writes it anew', async () => {
    await kindRecord(WORSHIP, 'Q99720003');
    await separate();
    // The note about the outline goes with the outline, as from any place.
    expect(await written(part)).toEqual({ ...WRITTEN, osm: null });
  });

  it('keeps what a curator claimed or decided, and the periods another source wrote', async () => {
    const claims = ['name_local', 'tags', 'metadata.website', 'makers', 'subjects.commemorates'];
    await pool.query('UPDATE experiences SET curated_fields = $2 WHERE id = $1', [part, claims]);
    await pool.query("UPDATE place_periods SET decided_by = $2, decided_at = NOW(), updated_at = clock_timestamp() WHERE experience_id = $1 AND says = 'ruined'", [part, curatorId]);
    await pool.query("INSERT INTO place_periods (experience_id, says, ordinal, from_year, source_id) VALUES ($1, 'founded', 1, 981, 1)", [part]);
    const { separatedId } = await separate();
    expect(await written(part)).toEqual({ ...WRITTEN, item: null, sitelinks: null, osm: null, periods: ['founded', 'ruined'] });
    expect(await written(separatedId)).toMatchObject({ makers: WRITTEN.makers, lines: null, periods: ['stood'] });
  });

  it('has it all back at once when the separation is taken back, and loses it again when that is undone', async () => {
    const { separationId } = await separate();
    const undone = await undoSeparation(separationId, curatorId);
    expect(undone.refusal).toBeUndefined();
    expect(await written(part)).toEqual(WRITTEN);

    expect((await undoMerge(undone.result!.mergeId, curatorId)).refusal).toBeUndefined();
    expect(await written(part)).toEqual(NOTHING);
  });

  it('keeps what a curator wrote or emptied on it since, when the kind comes back', async () => {
    const { separationId } = await separate();
    await pool.query(
      `UPDATE experiences SET tags = '["fortress"]', curated_fields = '{tags,name_local,metadata.website,makers,subjects.commemorates,ruined}' WHERE id = $1`, [part],
    );
    await undoSeparation(separationId, curatorId);
    expect(await written(part)).toEqual({
      ...WRITTEN, names: null, tags: ['fortress'], website: null, makers: null, lines: null, periods: ['stood'],
    });
  });

  it('does not take for the kind what a curator claimed on the separated place, when that comes back', async () => {
    const { separationId, separatedId } = await separate();
    await pool.query("UPDATE experiences SET tags = '[\"mine\"]', curated_fields = '{tags,metadata.website,makers}' WHERE id = $1", [separatedId]);
    await undoSeparation(separationId, curatorId);
    expect(await written(part)).toEqual({ ...WRITTEN, tags: null });
  });
});
