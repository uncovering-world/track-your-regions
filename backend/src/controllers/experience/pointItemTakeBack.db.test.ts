import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { pool } from '../../db/index.js';
import { claimedSql } from '../../db/claims.js';
import { recordComponentItems } from '../../services/sync/locationWriter.js';
import { answerComponentItemsUnderLock, openCandidates } from './componentItemController.js';
import { takeBackRecordItemUnderLock } from './pointItemTakeBackController.js';

/**
 * A confirmed component item taken back (#1317), against PostgreSQL, by the
 * component's record: the fort of Bologa confirmed for the component Bologa
 * with its picture and description, then taken back — the record has no item
 * and no claim, the part no picture and no description again, the candidate
 * is open again (#1336), and the act is logged. A component whose item a run
 * recorded off the reference is not a curator's to take back; a picture a
 * curator chose since the confirmation stays. Each component is a part of the
 * site, as the run parts a site of several points, so the item is on its
 * part's record and the picture, the description and the article on its
 * part's row (ADR-0156). A site's record of its own line takes the item alone.
 */

const SITE = 9870;
const CURATOR = '00000000-0000-4000-8000-000000009870';
const BOLOGA_FORT = 'Q98701';
const RESOLVED = 'Q98709';
const PICTURE = 'http://commons.wikimedia.org/wiki/Special:FilePath/Castrul%20Bologa.jpg';
const CREDIT = { author: 'A photographer', license: 'CC BY-SA 4.0', licenseUrl: null, detailsUrl: null };

let curatorId = 0;
let membershipId = 0;
let bologa = 0;
let resolved = 0;
let bologaPart = 0;
let fort = 0;

async function clear(): Promise<void> {
  await pool.query('DELETE FROM experiences WHERE id IN (SELECT part_id FROM experience_parts WHERE whole_id = $1)', [SITE]);
  await pool.query('DELETE FROM experience_curation_log WHERE experience_id = $1', [SITE]);
  await pool.query('DELETE FROM experiences WHERE id = $1', [SITE]);
  await pool.query('DELETE FROM users WHERE uuid = $1', [CURATOR]);
}

async function point(ref: string, name: string): Promise<number> {
  const row = await pool.query<{ id: number }>(
    `INSERT INTO experience_locations (experience_id, name, external_ref, location, curation_state)
     VALUES ($1, $2, $3, ST_SetSRID(ST_MakePoint(22.8752, 46.8853), 4326), 'auto') RETURNING id`,
    [SITE, name, ref],
  );
  await pool.query('INSERT INTO experience_location_placements (location_id, membership_id) VALUES ($1, $2)', [row.rows[0].id, membershipId]);
  return row.rows[0].id;
}

/** The record the run made in the site of a point's part, and the part. */
async function recordOf(locationId: number): Promise<{ record: number; part: number }> {
  return (await pool.query<{ record: number; part: number }>(
    `SELECT rec.id AS record, el.experience_id AS part FROM experience_locations el
       JOIN source_records rec ON rec.experience_id = el.experience_id AND rec.source_id = 10 AND rec.whole_id = $2
      WHERE el.id = $1`, [locationId, SITE],
  )).rows[0];
}

/** What a component holds: its item and the curator's claim on it, off its record, and its place's own fields and claims. */
const stored = async (recordId: number) => (await pool.query<{
  wikidata_item: string | null; claimed: boolean; image_url: string | null; credit: unknown; description: string | null;
  article: string | null; part_claims: string[];
}>(
  `SELECT rec.wikidata_items[1] AS wikidata_item, ${claimedSql('rec', 'wikidata_items')} AS claimed,
          part.image_url, part.metadata -> 'imageCredit' AS credit, part.subtitle AS description,
          part.metadata ->> 'wikipediaUrl' AS article, part.curated_fields AS part_claims
     FROM source_records rec JOIN experiences part ON part.id = rec.experience_id WHERE rec.id = $1`, [recordId],
)).rows[0];

const CONTENT = {
  imageUrl: PICTURE, credit: CREDIT, description: 'Roman fort in Cluj County, Romania', articleUrl: 'https://en.wikipedia.org/wiki/Castra_of_Bologa',
};
const confirm = () => answerComponentItemsUnderLock(SITE, curatorId, null, [{ recordId: bologa, item: BOLOGA_FORT, answer: 'accepted' }],
  new Map([[BOLOGA_FORT, CONTENT]]));

async function proposalFor(recordId: number, item: string, label: string): Promise<number> {
  return (await pool.query<{ id: number }>(
    `INSERT INTO experience_component_item_proposals
            (record_id, wikidata_item, item_label, distance_m, name_similarity, exact, basis)
     VALUES ($1, $2, $3, 20, 1, true, 'near') RETURNING id`,
    [recordId, item, label],
  )).rows[0].id;
}

beforeEach(async () => {
  await clear();
  curatorId = (await pool.query<{ id: number }>(
    `INSERT INTO users (uuid, display_name, role) VALUES ($1, 'A curator', 'curator') RETURNING id`, [CURATOR],
  )).rows[0].id;
  await pool.query(
    `INSERT INTO experiences (id, source_id, external_id, name, location)
     VALUES ($1, 1, '9870', 'Take-back fixture', ST_SetSRID(ST_MakePoint(22.87, 46.88), 4326))`,
    [SITE],
  );
  membershipId = (await pool.query<{ id: number }>(
    `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at)
     SELECT $1, s.kind_id, s.id, '9870', 'auto', NOW() FROM experience_sources s WHERE s.id = 1 RETURNING id`,
    [SITE],
  )).rows[0].id;
  const bologaPoint = await point('9870-001', 'Bologa');
  const resolvedPoint = await point('9870-002', 'Resolved');
  // Both components parts of the site, as the run leaves a site of several
  // points, and the second resolved by its reference, on its part's record.
  await pool.query('SELECT part_site_components($1, $2)', [SITE, membershipId]);
  await recordComponentItems(SITE, [{ ref: '9870-002', item: RESOLVED }], 1);
  ({ record: bologa, part: bologaPart } = await recordOf(bologaPoint));
  resolved = (await recordOf(resolvedPoint)).record;
  fort = await proposalFor(bologa, BOLOGA_FORT, 'Castrul Bologa');
});

afterAll(async () => {
  await clear();
  await pool.end();
});

describe('a confirmed component item taken back (#1317)', () => {
  it("takes the item, its claim and what the confirmation wrote off the component's record and part, reopens the candidate and logs it", async () => {
    await confirm();
    expect(await stored(bologa)).toMatchObject({
      wikidata_item: BOLOGA_FORT, claimed: true, image_url: PICTURE, article: 'https://en.wikipedia.org/wiki/Castra_of_Bologa',
    });

    const outcome = await takeBackRecordItemUnderLock(bologa, SITE, curatorId, null, BOLOGA_FORT);

    expect(outcome.result).toEqual({
      recordId: bologa, item: BOLOGA_FORT, cleared: ['image_url', 'description', 'metadata.wikipediaUrl'],
    });
    expect(await stored(bologa)).toEqual({
      wikidata_item: null, claimed: false, image_url: null, credit: null, description: null, article: null, part_claims: [],
    });
    const proposal = await pool.query<{ answer: string | null; answered_by: number | null; answered_at: Date | null; marked: boolean }>(
      'SELECT answer, answered_by, answered_at, taken_back_at IS NOT NULL AS marked FROM experience_component_item_proposals WHERE id = $1', [fort],
    );
    // Open again and marked: the card asks about the component with this
    // candidate at once, and neither batch confirmation takes it (#1336).
    expect(proposal.rows[0]).toEqual({ answer: null, answered_by: null, answered_at: null, marked: true });
    expect(await openCandidates(SITE, 'all')).toEqual([{ recordId: bologa, item: BOLOGA_FORT }]);
    expect(await openCandidates(SITE, 'exact')).toEqual([]);
    const log = await pool.query<{ action: string; details: unknown }>(
      `SELECT action, details FROM experience_curation_log WHERE experience_id = $1 ORDER BY id`, [SITE],
    );
    expect(log.rows.map(row => row.action)).toEqual(['component_items_answered', 'component_item_taken_back']);
    expect(log.rows[1].details).toEqual({
      recordId: bologa, point: 'Bologa', item: BOLOGA_FORT, label: 'Castrul Bologa',
      cleared: ['image_url', 'description', 'metadata.wikipediaUrl'],
    });
  });

  it('keeps a picture a curator chose since the confirmation, and says only the description and the article came off', async () => {
    await confirm();
    const mine = 'http://commons.wikimedia.org/wiki/Special:FilePath/My%20own%20photo.jpg';
    await pool.query(
      `UPDATE experiences SET image_url = $2, curated_fields = array_append(curated_fields, 'image_url') WHERE id = $1`,
      [bologaPart, mine],
    );

    const outcome = await takeBackRecordItemUnderLock(bologa, SITE, curatorId, null, BOLOGA_FORT);

    expect(outcome.result).toMatchObject({ cleared: ['description', 'metadata.wikipediaUrl'] });
    expect(await stored(bologa)).toMatchObject({ wikidata_item: null, part_claims: ['image_url'], image_url: mine, description: null });
  });

  it('refuses a component holding a different item than the history showed, writing nothing', async () => {
    // A history read before another curator took the fort back and confirmed
    // a different candidate names the fort; the component now holds the other one.
    await confirm();

    const stale = await takeBackRecordItemUnderLock(bologa, SITE, curatorId, null, 'Q98702');

    expect(stale.refusal).toMatchObject({ status: 409, error: expect.stringContaining('different item') });
    expect(await stored(bologa)).toMatchObject({ wikidata_item: BOLOGA_FORT, claimed: true, image_url: PICTURE });
    expect((await pool.query('SELECT answer FROM experience_component_item_proposals WHERE id = $1', [fort])).rows[0].answer).toBe('accepted');
  });

  it("refuses a component whose item a run recorded off the reference, and one with no item, writing nothing", async () => {
    const runs = await takeBackRecordItemUnderLock(resolved, SITE, curatorId, null, RESOLVED);
    expect(runs.refusal).toMatchObject({ status: 409, error: expect.stringContaining('recorded by a run') });
    expect(await stored(resolved)).toMatchObject({ wikidata_item: RESOLVED });

    const none = await takeBackRecordItemUnderLock(bologa, SITE, curatorId, null, BOLOGA_FORT);
    expect(none.refusal).toMatchObject({ status: 409, error: expect.stringContaining('no item to take back') });
    expect((await pool.query('SELECT count(*)::int AS n FROM experience_curation_log WHERE experience_id = $1', [SITE])).rows[0].n).toBe(0);
  });

  it("refuses a record no component of the place answers for under its lock, writing nothing", async () => {
    // Another site's component confirmed by its own site: named under this
    // site, it is not found, and its item stays.
    const other = (await pool.query<{ id: number }>(
      `INSERT INTO experiences (source_id, external_id, name, location)
       VALUES (1, '9871', 'Another site', ST_SetSRID(ST_MakePoint(23.5, 47.5), 4326)) RETURNING id`,
    )).rows[0].id;
    try {
      const otherRecord = (await pool.query<{ id: number }>(
        `INSERT INTO source_records (experience_id, whole_id, source_id, external_id, wikidata_items, curated_fields,
                                     curation_state, published_at)
         VALUES ($1, $1, 10, '9871', ARRAY['Q98711'], ARRAY['wikidata_items'], 'auto', NOW()) RETURNING id`, [other],
      )).rows[0].id;
      const outcome = await takeBackRecordItemUnderLock(otherRecord, SITE, curatorId, null, 'Q98711');
      expect(outcome.refusal).toMatchObject({ status: 404 });
      expect(await stored(otherRecord)).toMatchObject({ wikidata_item: 'Q98711', claimed: true });
    } finally {
      await pool.query('DELETE FROM experiences WHERE id = $1', [other]);
    }
  });

  it("confirms and takes back the item of a site's own list line on its record, writing nothing else on the site", async () => {
    // A site's record of its own line (ADR-0200): the item alone, since the
    // site holds its own picture and text.
    const line = (await pool.query<{ id: number }>(
      `INSERT INTO source_records (experience_id, whole_id, source_id, external_id, curation_state, published_at)
       VALUES ($1, $1, 10, '9870-000', 'auto', NOW()) RETURNING id`, [SITE],
    )).rows[0].id;
    await proposalFor(line, 'Q98700', 'The site itself');

    const confirmed = await answerComponentItemsUnderLock(SITE, curatorId, null, [{ recordId: line, item: 'Q98700', answer: 'accepted' }],
      new Map([['Q98700', CONTENT]]));
    expect(confirmed.result).toMatchObject({ accepted: 1, pictured: 0 });
    expect(await stored(line)).toMatchObject({ wikidata_item: 'Q98700', claimed: true, image_url: null, description: null });

    const outcome = await takeBackRecordItemUnderLock(line, SITE, curatorId, null, 'Q98700');
    expect(outcome.result).toEqual({ recordId: line, item: 'Q98700', cleared: [] });
    expect(await stored(line)).toMatchObject({ wikidata_item: null, claimed: false });
    expect(await openCandidates(SITE, 'all')).toEqual(expect.arrayContaining([{ recordId: line, item: 'Q98700' }]));
  });
});
