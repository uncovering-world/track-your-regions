import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { pool } from '../../db/index.js';
import { claimedSql } from '../../db/claims.js';
import { itemRefusedSql } from '../../db/componentItemRefusal.js';
import { writeComponentLines, writeLineItems } from '../../services/sync/componentLineWriter.js';
import { readOutlinesAfterCommit } from '../../services/sync/osm/outlinesAfterCommit.js';
import { answerComponentItemsUnderLock, openCandidates } from './componentItemController.js';
import { setPartItemUnderLock } from './partItemController.js';
import { takeBackCatalogueRefusalUnderLock, takeBackPointItem, takeBackRecordItemUnderLock } from './pointItemTakeBackController.js';

// The outline read an answer asks for runs after the response (#3293); here, which places it asks.
vi.mock('../../services/sync/osm/outlinesAfterCommit.js', () => ({ readOutlinesAfterCommit: vi.fn() }));

/**
 * A confirmed component item taken back (#1317), against PostgreSQL, by the
 * component's record: the fort of Bologa confirmed for the component Bologa
 * with its picture and description, then taken back — the record has no item
 * and no claim, the part no picture and no description again, the candidate
 * is open again (#1336), and the act is logged. A component whose item a run
 * recorded off the reference is not a curator's to take back; a picture a
 * curator chose since the confirmation stays. Each component is a part of the
 * site, as the run parts a site of several lines, so the item is on its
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

/** The record the run made in the site under `ref`, and its part. */
async function recordOf(ref: string): Promise<{ record: number; part: number }> {
  return (await pool.query<{ record: number; part: number }>(
    `SELECT rec.id AS record, rec.experience_id AS part FROM source_records rec
      WHERE rec.source_id = 10 AND rec.whole_id = $1 AND rec.external_id = $2`, [SITE, ref],
  )).rows[0];
}

/** What a component holds: its item and the curator's claim on it, off its record, and its place's own fields and claims. */
const stored = async (recordId: number) => (await pool.query<{
  wikidata_item: string | null; claimed: boolean; image_url: string | null; credit: unknown; description: string | null;
  article: string | null; website: string | null; part_claims: string[];
}>(
  `SELECT rec.wikidata_items[1] AS wikidata_item, ${claimedSql('rec', 'wikidata_items')} AS claimed,
          part.image_url, part.metadata -> 'imageCredit' AS credit, part.subtitle AS description,
          part.metadata ->> 'wikipediaUrl' AS article, part.metadata ->> 'website' AS website, part.curated_fields AS part_claims
     FROM source_records rec JOIN experiences part ON part.id = rec.experience_id WHERE rec.id = $1`, [recordId],
)).rows[0];

const CONTENT = {
  imageUrl: PICTURE, credit: CREDIT, description: 'Roman fort in Cluj County, Romania', articleUrl: 'https://en.wikipedia.org/wiki/Castra_of_Bologa',
  websiteUrl: 'https://castra.example/',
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
  vi.mocked(readOutlinesAfterCommit).mockClear();
  await clear();
  curatorId = (await pool.query<{ id: number }>(
    `INSERT INTO users (uuid, display_name, role) VALUES ($1, 'A curator', 'curator') RETURNING id`, [CURATOR],
  )).rows[0].id;
  await pool.query(
    `INSERT INTO experiences (id, name, location)
     VALUES ($1, 'Take-back fixture', ST_SetSRID(ST_MakePoint(22.87, 46.88), 4326))`,
    [SITE],
  );
  await pool.query(
    `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at)
     SELECT $1, s.kind_id, s.id, '9870', 'auto', NOW() FROM experience_sources s WHERE s.id = 1`,
    [SITE],
  );
  // Both components parts of the site, as the run leaves a site of several
  // lines, and the second resolved by its reference, on its part's record.
  await writeComponentLines(SITE, [
    { name: 'Bologa', ref: '9870-001', lon: 22.8752, lat: 46.8853 },
    { name: 'Resolved', ref: '9870-002', lon: 22.8752, lat: 46.8853 },
  ], { sourceId: 1, syncLogId: null });
  await writeLineItems(SITE, [{ ref: '9870-002', item: RESOLVED }]);
  ({ record: bologa, part: bologaPart } = await recordOf('9870-001'));
  resolved = (await recordOf('9870-002')).record;
  fort = await proposalFor(bologa, BOLOGA_FORT, 'Castrul Bologa');
});

afterAll(async () => {
  await clear();
  await pool.end();
});

describe('a confirmed component item taken back (#1317)', () => {
  it('asks for the outlines of the part given its item, and of the place the record answers under once the item is taken back (#3293)', async () => {
    const outlines = vi.mocked(readOutlinesAfterCommit);
    await confirm();
    expect(outlines).toHaveBeenCalledWith([bologaPart]);
    outlines.mockClear();

    const admin = { id: curatorId, role: 'admin' } as Express.User;
    const params = { id: SITE, recordId: bologa };
    await expect(takeBackPointItem({ params, body: { item: 'Q98702' }, caller: admin })).rejects.toMatchObject({ statusCode: 409 });
    expect(outlines).not.toHaveBeenCalled();

    await takeBackPointItem({ params, body: { item: BOLOGA_FORT }, caller: admin });
    expect(outlines).toHaveBeenCalledWith([SITE]);
  });

  it("takes the item, its claim and what the confirmation wrote off the component's record and part, reopens the candidate and logs it", async () => {
    await confirm();
    expect(await stored(bologa)).toMatchObject({
      wikidata_item: BOLOGA_FORT, claimed: true, image_url: PICTURE, article: 'https://en.wikipedia.org/wiki/Castra_of_Bologa',
      website: 'https://castra.example/',
    });

    const outcome = await takeBackRecordItemUnderLock(bologa, SITE, curatorId, null, BOLOGA_FORT);

    expect(outcome.result).toEqual({
      recordId: bologa, item: BOLOGA_FORT, cleared: ['image_url', 'description', 'metadata.wikipediaUrl', 'metadata.website'], followed: [],
    });
    expect(await stored(bologa)).toEqual({
      wikidata_item: null, claimed: false, image_url: null, credit: null, description: null, article: null, website: null, part_claims: [],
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
      cleared: ['image_url', 'description', 'metadata.wikipediaUrl', 'metadata.website'], followed: [],
    });
  });

  it('keeps a picture a curator chose since the confirmation, and says only the description, the article and the website came off', async () => {
    await confirm();
    const mine = 'http://commons.wikimedia.org/wiki/Special:FilePath/My%20own%20photo.jpg';
    await pool.query(
      `UPDATE experiences SET image_url = $2, curated_fields = array_append(curated_fields, 'image_url') WHERE id = $1`,
      [bologaPart, mine],
    );

    const outcome = await takeBackRecordItemUnderLock(bologa, SITE, curatorId, null, BOLOGA_FORT);

    expect(outcome.result).toMatchObject({ cleared: ['description', 'metadata.wikipediaUrl', 'metadata.website'] });
    expect(await stored(bologa)).toMatchObject({ wikidata_item: null, part_claims: ['image_url'], image_url: mine, description: null });
  });

  it('keeps the item off the component until a curator says yes again, on the card or on the part (ADR-0301)', async () => {
    const refused = async () => (await pool.query<{ refused: boolean }>(
      `SELECT ${itemRefusedSql('$1::int', '$2::text')} AS refused`, [bologaPart, BOLOGA_FORT],
    )).rows[0].refused;
    const takeBack = () => takeBackRecordItemUnderLock(bologa, SITE, curatorId, null, BOLOGA_FORT);
    await confirm();
    expect(await refused()).toBe(false);
    // The yes that was taken back is no later word.
    await takeBack();
    expect(await refused()).toBe(true);
    await confirm();
    expect(await refused()).toBe(false);
    // Nor is a yes older than the no, as one given for the part's record in another site.
    await pool.query(`UPDATE experience_component_item_proposals SET answered_at = answered_at - interval '1 day' WHERE id = $1`, [fort]);
    expect(await refused()).toBe(true);
    await takeBack();
    expect(await refused()).toBe(true);
    const named = { partId: bologaPart, recordId: bologa, answerer: SITE };
    await setPartItemUnderLock(named, curatorId, null, { item: BOLOGA_FORT, shown: null }, CONTENT);
    expect(await refused()).toBe(false);
    await takeBack();
    expect(await refused()).toBe(true);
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
      `INSERT INTO experiences (name, location)
       VALUES ('Another site', ST_SetSRID(ST_MakePoint(23.5, 47.5), 4326)) RETURNING id`,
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
    expect(outcome.result).toEqual({ recordId: line, item: 'Q98700', cleared: [], followed: [] });
    expect(await stored(line)).toMatchObject({ wikidata_item: null, claimed: false });
    expect(await openCandidates(SITE, 'all')).toEqual(expect.arrayContaining([{ recordId: line, item: 'Q98700' }]));
  });
});

/**
 * The catalogue's refusal of a candidate on Jev's reading taken back (#3139,
 * ADR-0271): the candidate is open again and marked, so only a curator
 * answers it; a curator's refusal stays.
 */
describe("the catalogue's refusal of a component candidate taken back", () => {
  /** The candidate as it stands: its answer, who gave it, and whether it is marked taken back. */
  const proposalRow = async () => (await pool.query<{ answer: string | null; answered_by: number | null; by_catalogue: boolean; marked: boolean }>(
    `SELECT answer, answered_by, answered_by_catalogue AS by_catalogue, taken_back_at IS NOT NULL AS marked
       FROM experience_component_item_proposals WHERE id = $1`, [fort],
  )).rows[0];

  it('opens the candidate again, marked so only a curator answers it, and logs it as a refusal taken back', async () => {
    await pool.query(
      `UPDATE experience_component_item_proposals
          SET answer = 'refused', answered_at = NOW(), answered_by_catalogue = true WHERE id = $1`, [fort],
    );

    const outcome = await takeBackCatalogueRefusalUnderLock(bologa, SITE, curatorId, null, BOLOGA_FORT);

    expect(outcome.result).toEqual({ recordId: bologa, item: BOLOGA_FORT });
    expect(await proposalRow()).toEqual({ answer: null, answered_by: null, by_catalogue: false, marked: true });
    expect(await openCandidates(SITE, 'all')).toEqual([{ recordId: bologa, item: BOLOGA_FORT }]);
    const log = await pool.query<{ action: string; curator_id: number | null; details: unknown }>(
      `SELECT action, curator_id, details FROM experience_curation_log WHERE experience_id = $1 ORDER BY id`, [SITE],
    );
    expect(log.rows).toEqual([{
      action: 'component_item_taken_back', curator_id: curatorId,
      details: { recordId: bologa, point: 'Bologa', item: BOLOGA_FORT, label: 'Castrul Bologa', refusal: true },
    }]);
  });

  it('leaves the refusal of a component that has been given an item since, which is asked about no candidate', async () => {
    await pool.query(
      `UPDATE experience_component_item_proposals
          SET answer = 'refused', answered_at = NOW(), answered_by_catalogue = true WHERE id = $1`, [fort],
    );
    await pool.query("UPDATE source_records SET wikidata_items = ARRAY['Q1000000991'] WHERE id = $1", [bologa]);

    expect((await takeBackCatalogueRefusalUnderLock(bologa, SITE, curatorId, null, BOLOGA_FORT)).refusal)
      .toEqual({ status: 409, error: 'Bologa already has an item — take that back first, then this refusal' });
    expect(await proposalRow()).toEqual({ answer: 'refused', answered_by: null, by_catalogue: true, marked: false });
  });

  it("leaves a curator's refusal refused, and refuses a candidate no longer refused or not the place's", async () => {
    await pool.query(
      `UPDATE experience_component_item_proposals
          SET answer = 'refused', answered_at = NOW(), answered_by = $2 WHERE id = $1`, [fort, curatorId],
    );
    expect((await takeBackCatalogueRefusalUnderLock(bologa, SITE, curatorId, null, BOLOGA_FORT)).refusal)
      .toEqual({ status: 409, error: "A curator refused this candidate, and a curator's no stays" });
    expect(await proposalRow()).toEqual({ answer: 'refused', answered_by: curatorId, by_catalogue: false, marked: false });

    await pool.query('UPDATE experience_component_item_proposals SET answer = NULL, answered_by = NULL WHERE id = $1', [fort]);
    expect((await takeBackCatalogueRefusalUnderLock(bologa, SITE, curatorId, null, BOLOGA_FORT)).refusal)
      .toEqual({ status: 409, error: 'This candidate is no longer refused — reload the history' });
    expect((await takeBackCatalogueRefusalUnderLock(bologa, SITE, curatorId, null, 'Q98799')).refusal)
      .toEqual({ status: 404, error: 'No component of this place has that candidate' });
    const log = await pool.query('SELECT 1 FROM experience_curation_log WHERE experience_id = $1', [SITE]);
    expect(log.rowCount).toBe(0);
  });
});
