import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { pool } from '../../db/index.js';
import { insertChange } from '../../testSupport/changes.js';
import { creditOnFilePage, type ImageCredit } from '../../services/sync/imageCredit.js';
import { upsertExperienceRecord, type ExperienceUpsertParams } from '../../services/sync/experienceUpsert.js';
import { writeFoundPicture } from '../../services/sync/pictureRepair.js';
import { refuseUnderLock } from './declineHeldController.js';
import { separateMembership, undoSeparation } from './membershipSeparation.js';
import { mergePlaces, undoMerge } from './placeMerge.js';
import { publishUnderLock } from './publishController.js';

/**
 * What a curator refused of a source's values does when its record is
 * separated into a place of its own (ADR-0344), executed against PostgreSQL
 * through the writers that decide it.
 *
 * The fixture is a cathedral and the museum inside it as one place, which two
 * sources fill, each by an item of its own. The museum's source comes first in
 * the order, so its values are the ones a run holds for a curator. Ids and
 * items are the fixture's own, deleted before and after.
 */

const PLACE = 93460;
/** The cathedral once more, which the place is merged into. */
const TWIN = 93461;
/** One the place itself was separated from. */
const FURTHER = 93462;
const ITEMS = { cathedral: 'Q93460001', museum: 'Q93460002' };
const CURATOR = '00000000-0000-4000-8000-000000093460';
const file = (name: string) => `https://commons.wikimedia.org/wiki/Special:FilePath/${name}.jpg`;
const article = (title: string) => `https://en.wikipedia.org/wiki/${title}`;
const credit = (author: string) => ({ author, license: 'CC BY-SA 4.0' });

/** What each source gives at first, and what the museum's proposes afterwards. */
const CATHEDRAL = {
  name: 'Cathedral (refusal fixture)', subtitle: 'Gothic cathedral', lon: 11.8038, lat: 51.1548, imageUrl: file('nave'),
  metadata: { imageCredit: credit('Nave photographer'), wikipediaUrl: article('Cathedral'), website: 'https://cathedral.example/' },
};
const WRONG = {
  name: 'Car park', subtitle: 'car park by the cathedral', lon: 11.8238, lat: 51.1548, imageUrl: file('cars'),
  metadata: { imageCredit: credit('Cars photographer'), wikipediaUrl: article('Car_park'), website: 'https://parking.example/' },
};
const MUSEUM = {
  name: 'Cathedral museum', subtitle: 'museum of church art', lon: 11.8040, lat: 51.1549, imageUrl: file('treasury'),
  metadata: { imageCredit: credit('Treasury photographer'), wikipediaUrl: article('Cathedral_museum'), website: 'https://museum.example/' },
};

let sources = { cathedral: 0, museum: 0 };
let curatorId = 0;
let museumRecord = 0;
const logs: number[] = [];

async function clear(): Promise<void> {
  const ids = (await pool.query<{ id: number }>(
    `SELECT id FROM experiences WHERE id IN ($1, ${TWIN}, ${FURTHER})
      UNION SELECT experience_id FROM source_records WHERE external_id = ANY($2::text[])
      UNION (WITH RECURSIVE apart (id) AS (
               SELECT separated_id FROM experience_separations WHERE original_id = $1
               UNION SELECT s.separated_id FROM experience_separations s JOIN apart ON s.original_id = apart.id)
             SELECT id FROM apart)`, [PLACE, Object.values(ITEMS)],
  )).rows.map(row => row.id);
  await pool.query('DELETE FROM experience_separations WHERE original_id = ANY($1) OR separated_id = ANY($1)', [ids]);
  await pool.query('DELETE FROM experience_merges WHERE survivor_id = ANY($1) OR folded_id = ANY($1)', [ids]);
  await pool.query('DELETE FROM place_identifier_verdicts WHERE experience_id = ANY($1)', [ids]);
  await pool.query('UPDATE experiences SET merged_into_id = NULL WHERE id = ANY($1)', [ids]);
  await pool.query('DELETE FROM experience_curation_log WHERE experience_id = ANY($1)', [ids]);
  await pool.query('DELETE FROM experiences WHERE id = ANY($1)', [ids]);
  await pool.query('DELETE FROM experience_sync_logs WHERE id = ANY($1::int[])', [logs.splice(0)]);
  await pool.query('DELETE FROM users WHERE uuid = $1', [CURATOR]);
}

/** One run of a source over its item, its log and its change record written as a run writes them. */
async function run(of: keyof typeof ITEMS, reading: Partial<ExperienceUpsertParams>) {
  const log = (await pool.query<{ id: number }>(
    `INSERT INTO experience_sync_logs (source_id, status, completed_at) VALUES ($1, 'success', NOW()) RETURNING id`, [sources[of]],
  )).rows[0].id;
  logs.push(log);
  const outcome = await upsertExperienceRecord({
    sourceId: sources[of], externalId: ITEMS[of], nameLocal: {}, description: null, type: null, tags: [], ...CATHEDRAL, ...reading,
  }, { syncLogId: log });
  const { changedFields, heldFields } = outcome.changeSet;
  if (changedFields.length + heldFields.length > 0) {
    await insertChange(pool, {
      syncLogId: log, experienceId: outcome.experienceId, externalId: ITEMS[of],
      fields: [...changedFields, ...heldFields.map(change => ({ ...change, held: true }))],
    });
  }
  return { log, held: heldFields.map(change => change.field).sort(), written: changedFields.map(change => change.field), placeId: outcome.experienceId };
}

const shown = async (id: number) => (await pool.query(
  `SELECT name, subtitle, ST_X(location) AS lon, image_url AS image, metadata -> 'imageCredit' ->> 'author' AS author,
          metadata ->> 'wikipediaUrl' AS article, metadata ->> 'website' AS website FROM experiences WHERE id = $1`, [id],
)).rows[0];

/** The run whose proposal the museum's record asks a curator about. */
const asks = async () => (await pool.query<{ run: number | null }>(
  'SELECT pending_change_sync_log_id AS run FROM source_records WHERE id = $1', [museumRecord],
)).rows[0].run;

const separate = async () => {
  const { result, refusal } = await separateMembership({ placeId: PLACE, membershipId: museumRecord, separatedBy: curatorId });
  expect(refusal).toBeUndefined();
  return result!;
};

const PLACE_FIELDS = ['imageUrl', 'location', 'metadata.imageCredit', 'metadata.website', 'metadata.wikipediaUrl', 'name', 'subtitle'];

/** The museum's source proposes `WRONG`, and a curator refuses all of it. */
async function refuseWrong(): Promise<number> {
  const { log, held } = await run('museum', WRONG);
  expect(held).toEqual(PLACE_FIELDS);
  expect((await refuseUnderLock(PLACE, curatorId, null, null, log, museumRecord)).refusal).toBeUndefined();
  expect(await asks()).toBeNull();
  return log;
}

/** Everything the museum's record reports is accepted of it. */
const acceptMuseum = () => pool.query(
  `UPDATE source_records SET accepted_name = $2, accepted_subtitle = $3, accepted_image_url = $4, accepted_image_credit = $5::jsonb,
          accepted_wikipedia_url = $6, accepted_website = $7, accepted_location = ST_SetSRID(ST_MakePoint($8, $9), 4326) WHERE id = $1`,
  [museumRecord, MUSEUM.name, MUSEUM.subtitle, MUSEUM.imageUrl, JSON.stringify(MUSEUM.metadata.imageCredit),
    MUSEUM.metadata.wikipediaUrl, MUSEUM.metadata.website, MUSEUM.lon, MUSEUM.lat],
);

beforeEach(async () => {
  await clear();
  curatorId = (await pool.query<{ id: number }>(
    `INSERT INTO users (uuid, display_name, role) VALUES ($1, 'A curator', 'curator') RETURNING id`, [CURATOR],
  )).rows[0].id;
  const [first, second] = (await pool.query<{ id: number }>(
    `SELECT id FROM experience_sources WHERE name IN ('Places of worship', 'Archaeology') AND requires_curation ORDER BY display_priority`,
  )).rows.map(row => row.id);
  sources = { museum: first, cathedral: second };
  await pool.query(
    `INSERT INTO experiences (id, name, location) VALUES ($1, $2, ST_SetSRID(ST_MakePoint($3, $4), 4326))`,
    [PLACE, CATHEDRAL.name, CATHEDRAL.lon, CATHEDRAL.lat],
  );
  for (const of of ['cathedral', 'museum'] as const) {
    const { rows } = await pool.query<{ id: number }>(
      `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at)
       SELECT $1, s.kind_id, s.id, $3, 'auto', NOW() FROM experience_sources s WHERE s.id = $2 RETURNING id`,
      [PLACE, sources[of], ITEMS[of]],
    );
    museumRecord = rows[0].id;
  }
  await pool.query(
    `UPDATE source_records SET accepted_name = $2, accepted_subtitle = $3, accepted_image_url = $4, accepted_image_credit = $5::jsonb,
            accepted_wikipedia_url = $6, accepted_website = $7, accepted_location = ST_SetSRID(ST_MakePoint($8, $9), 4326)
      WHERE experience_id = $1 AND id <> $10`,
    [PLACE, CATHEDRAL.name, CATHEDRAL.subtitle, CATHEDRAL.imageUrl, JSON.stringify(CATHEDRAL.metadata.imageCredit),
      CATHEDRAL.metadata.wikipediaUrl, CATHEDRAL.metadata.website, CATHEDRAL.lon, CATHEDRAL.lat, museumRecord],
  );
});

afterAll(async () => {
  await clear();
  await pool.end();
});

describe("a separated record whose values a curator refused (ADR-0344)", () => {
  it('shows none of them, a name and a point aside, which are the original\'s, and asks about them again', async () => {
    const log = await refuseWrong();
    const before = await shown(PLACE);

    const { separatedId } = await separate();

    expect(await shown(separatedId)).toEqual({
      name: CATHEDRAL.name, subtitle: null, lon: CATHEDRAL.lon, image: null, author: null, article: null, website: null,
    });
    expect(await shown(PLACE)).toEqual(before);
    expect(await asks()).toBe(log);
    // Every one of them is open: a refusal on the new place finds them all.
    const { result } = await refuseUnderLock(separatedId, curatorId, null, null, log, museumRecord);
    expect([...result!.declinedFields].sort()).toEqual(PLACE_FIELDS);
  });

  it('shows what was accepted of the source before, and asks about the refused again', async () => {
    await acceptMuseum();
    const log = await refuseWrong();

    const { separatedId } = await separate();

    expect(await shown(separatedId)).toEqual({
      name: MUSEUM.name, subtitle: MUSEUM.subtitle, lon: MUSEUM.lon, image: MUSEUM.imageUrl, author: 'Treasury photographer',
      article: MUSEUM.metadata.wikipediaUrl, website: MUSEUM.metadata.website,
    });
    expect(await asks()).toBe(log);
  });

  it('is written them by no run and no picture repair until the curator answers, and shows what they publish', async () => {
    await refuseWrong();
    const { separatedId } = await separate();

    // A first subtitle passes the gate by itself, and this one does not.
    const { held, written, placeId, log } = await run('museum', WRONG);
    expect(placeId).toBe(separatedId);
    expect(held).toEqual(PLACE_FIELDS);
    expect(written).toEqual([]);
    const repaired = { id: separatedId, external_id: ITEMS.museum };
    expect(await writeFoundPicture(repaired, WRONG.imageUrl, creditOnFilePage(WRONG.imageUrl))).toBe('declined');
    expect(await shown(separatedId)).toMatchObject({ subtitle: null, image: null });

    const { refusal } = await publishUnderLock(separatedId, curatorId, null, {
      heldFields: ['subtitle'], expectedSyncLogId: log, membershipId: museumRecord,
    });
    expect(refusal).toBeUndefined();
    expect(await shown(separatedId)).toMatchObject({ subtitle: WRONG.subtitle, image: null });
    expect(await shown(PLACE)).toMatchObject({ subtitle: CATHEDRAL.subtitle });

    // Their answer here stands before the one for the cathedral: gone and back, a first subtitle passes again.
    await pool.query('UPDATE source_records SET accepted_name = $2, accepted_subtitle = NULL, reported_subtitle = NULL WHERE id = $1', [museumRecord, MUSEUM.name]);
    expect(await shown(separatedId)).toMatchObject({ subtitle: null });
    expect((await run('museum', WRONG)).held).not.toContain('subtitle');
  });

  it('takes a value nobody refused as before', async () => {
    const { log } = await run('museum', WRONG);
    await refuseUnderLock(PLACE, curatorId, null, { fields: ['subtitle'] }, log, museumRecord);
    const { separatedId } = await separate();
    expect(await shown(separatedId)).toMatchObject({ name: WRONG.name, lon: WRONG.lon, subtitle: null });
    expect(await asks()).toBe(log);
  });

  it('holds when the record is separated a second time before anyone answered', async () => {
    await refuseWrong();
    const { separatedId: first } = await separate();
    await pool.query(
      `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at)
       SELECT $1, s.kind_id, s.id, 'Q93460003', 'auto', NOW() FROM experience_sources s WHERE s.name = 'Public art'`, [first],
    );
    const { result, refusal } = await separateMembership({ placeId: first, membershipId: museumRecord, separatedBy: curatorId });
    expect(refusal).toBeUndefined();
    expect(await shown(result!.separatedId)).toMatchObject({ subtitle: null, image: null });
    expect(await asks()).not.toBeNull();
    expect((await run('museum', WRONG)).written).not.toContain('subtitle');
  });

  it.each([
    ['the place it was refused for', (_separated: number) => PLACE],
    ['the separated place', (separated: number) => separated],
  ])('holds when %s is merged into another', async (_which, folded) => {
    await refuseWrong();
    const { separatedId } = await separate();
    await pool.query(
      'INSERT INTO experiences (id, name, location) VALUES ($1, $2, ST_SetSRID(ST_MakePoint($3, $4), 4326))',
      [TWIN, CATHEDRAL.name, CATHEDRAL.lon, CATHEDRAL.lat],
    );
    const { refusal } = await mergePlaces({ survivorId: TWIN, foldedId: folded(separatedId), mergedBy: curatorId, reason: 'curator' });
    expect(refusal).toBeUndefined();
    const { written, placeId } = await run('museum', WRONG);
    expect(written).not.toContain('subtitle');
    expect(await shown(placeId)).toMatchObject({ subtitle: null });
  });

  it('is under the answer of the place the original was merged into, not the one the merge left on the original', async () => {
    await refuseWrong();
    const { separatedId } = await separate();
    // The original's own answer took the subtitle; the cathedral's other row refused it, and keeps its answer in the merge.
    await pool.query(
      'INSERT INTO experiences (id, name, location) VALUES ($1, $2, ST_SetSRID(ST_MakePoint($3, $4), 4326))',
      [TWIN, CATHEDRAL.name, CATHEDRAL.lon, CATHEDRAL.lat],
    );
    await pool.query(`UPDATE experience_held_decisions SET answer = 'published' WHERE experience_id = $1 AND field = 'subtitle'`, [PLACE]);
    await pool.query(
      `INSERT INTO experience_held_decisions (experience_id, field, value, answer, decided_by)
       SELECT $1, field, value, 'refused', decided_by FROM experience_held_decisions WHERE experience_id = $2 AND field = 'subtitle'`, [TWIN, PLACE],
    );
    // A place the original was itself separated from took it too, and is further away than the one it is merged into.
    await pool.query(
      `INSERT INTO experiences (id, name, location) SELECT $1, name, location FROM experiences WHERE id = $2`, [FURTHER, PLACE],
    );
    await pool.query(
      `INSERT INTO experience_held_decisions (experience_id, field, value, answer, decided_by)
       SELECT $1, field, value, answer, decided_by FROM experience_held_decisions WHERE experience_id = $2 AND field = 'subtitle'`, [FURTHER, PLACE],
    );
    await pool.query("INSERT INTO experience_separations (original_id, separated_id, separated_by, moved) VALUES ($1, $2, $3, '{}')", [FURTHER, PLACE, curatorId]);
    expect((await mergePlaces({ survivorId: TWIN, foldedId: PLACE, mergedBy: curatorId, reason: 'curator' })).refusal).toBeUndefined();

    expect((await run('museum', WRONG)).held).toContain('subtitle');
    expect(await shown(separatedId)).toMatchObject({ subtitle: null });
  });

  it('is given no picture under a credit alone refused, by a run or a repair', async () => {
    const { log } = await run('museum', WRONG);
    await refuseUnderLock(PLACE, curatorId, null, { fields: ['metadata.imageCredit'] }, log, museumRecord);
    // The two are answered together; a run that brought another credit for the same picture asked about the credit alone.
    await pool.query("DELETE FROM experience_held_decisions WHERE experience_id = $1 AND field = 'imageUrl'", [PLACE]);
    const { separatedId } = await separate();
    expect(await shown(separatedId)).toMatchObject({ image: null, author: null });

    const repaired = { id: separatedId, external_id: ITEMS.museum };
    expect(await writeFoundPicture(repaired, WRONG.imageUrl, WRONG.metadata.imageCredit as ImageCredit)).toBe('declined');
    await run('museum', WRONG);
    expect(await shown(separatedId)).toMatchObject({ image: null, author: null });
  });

  it('brings the refusal back with the undo, and asks again when that is undone', async () => {
    const log = await refuseWrong();
    const before = await shown(PLACE);
    const { separationId } = await separate();

    const { result: undone } = await undoSeparation(separationId, curatorId);
    expect(await shown(PLACE)).toEqual(before);
    expect(await asks()).toBeNull();

    expect((await undoMerge(undone!.mergeId, curatorId)).refusal).toBeUndefined();
    expect(await asks()).toBe(log);
  });
});
