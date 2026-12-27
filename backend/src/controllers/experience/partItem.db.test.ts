import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { inTransaction, pool } from '../../db/index.js';
import { claimedSql } from '../../db/claims.js';
import { writeComponentContents } from '../../services/sync/componentContentWriter.js';
import { writeComponentLines, writeLineItems } from '../../services/sync/componentLineWriter.js';
import { contentsOf } from '../../services/sync/componentItemQueries.js';
import { fetchOneCommonsCredit } from '../../services/sync/imageCredit.js';
import { lockExperience } from '../../db/experienceWriter.js';
import { releaseRecordItem, setPartRecordItem } from './componentItemAnswers.js';
import { readItemContent, readRemainingChoice } from './partItemContent.js';
import { takeBackRecordItemUnderLock } from './pointItemTakeBackController.js';
import { writeHeldLineFields, writePartPlaceFields } from '../../db/partFieldsWriter.js';
import { getPartItems, releasePartItem, setPartItem, setPartItemUnderLock } from './partItemController.js';
import { readOutlinesAfterCommit } from '../../services/sync/osm/outlinesAfterCommit.js';

vi.mock('../../services/sync/componentItemQueries.js', async original => ({
  ...(await original<typeof import('../../services/sync/componentItemQueries.js')>()), contentsOf: vi.fn(),
}));
vi.mock('../../services/sync/imageCredit.js', async original => ({
  ...(await original<typeof import('../../services/sync/imageCredit.js')>()), fetchOneCommonsCredit: vi.fn(),
}));
// The outline read a save asks for runs after the response (#3293); here, which places it asks.
vi.mock('../../services/sync/osm/outlinesAfterCommit.js', () => ({ readOutlinesAfterCommit: vi.fn() }));

/**
 * A part's Wikidata item corrected on its own card (#1944), against
 * PostgreSQL. A part whose reference the run resolved to a wider item, with
 * that item's picture and subtitle, as the Praetorium of Cologne showed the
 * Roman colony's: given another item, its picture follows and the old
 * subtitle goes, since the new item states none; the run's next item and
 * contents leave it alone; taken off, it holds nothing and the run does not
 * put the item back; handed back, the run's item returns. An item another
 * part already is, and a card read before a change, are refused.
 */

const SITE = 9944;
/** A second site one of whose lines is the same part, as a merge of two sites' parts leaves it. */
const OTHER_SITE = 9945;
const CURATOR = '00000000-0000-4000-8000-000000009944';
const WIDER = 'Q99441';
const OWN = 'Q99442';
const NEIGHBOUR = 'Q99443';
const WIDER_PICTURE = 'http://commons.wikimedia.org/wiki/Special:FilePath/A%20church%20of%20the%20colony.jpg';
const OWN_PICTURE = 'http://commons.wikimedia.org/wiki/Special:FilePath/The%20praetorium.jpg';
const CREDIT = { author: 'A photographer', license: 'CC BY-SA 4.0', licenseUrl: null, detailsUrl: null };
const RUN = { sourceId: 1, syncLogId: null };

let curatorId = 0;
let record = 0;
let part = 0;
let neighbourRecord = 0;

async function clear(): Promise<void> {
  await pool.query('DELETE FROM experience_curation_log WHERE experience_id IN (SELECT part_id FROM experience_parts WHERE whole_id = $1)', [SITE]);
  await pool.query(
    `DELETE FROM experiences WHERE id IN (SELECT part_id FROM experience_parts WHERE whole_id = ANY($1::int[]))
        OR id IN (SELECT experience_id FROM source_records WHERE whole_id = $2)`, [[SITE, OTHER_SITE], OTHER_SITE],
  );
  await pool.query('DELETE FROM experiences WHERE id = ANY($1::int[])', [[SITE, OTHER_SITE]]);
  await pool.query('DELETE FROM users WHERE uuid = $1', [CURATOR]);
}

async function recordOf(ref: string): Promise<{ record: number; part: number }> {
  return (await pool.query<{ record: number; part: number }>(
    `SELECT rec.id AS record, rec.experience_id AS part FROM source_records rec
      WHERE rec.source_id = 10 AND rec.whole_id = $1 AND rec.external_id = $2`, [SITE, ref],
  )).rows[0];
}

const stored = async () => (await pool.query<{
  item: string | null; chosen: boolean; image_url: string | null; subtitle: string | null; article: string | null;
}>(
  `SELECT rec.wikidata_items[1] AS item, ${claimedSql('rec', 'wikidata_items')} AS chosen,
          part.image_url, part.subtitle, part.metadata ->> 'wikipediaUrl' AS article
     FROM source_records rec JOIN experiences part ON part.id = rec.experience_id WHERE rec.id = $1`, [record],
)).rows[0];

/** What the record holds of its item, reported and accepted: subtitle, picture, credit, article. */
const readingOf = async (id: number) => (await pool.query<{ reported: unknown[]; accepted: unknown[] }>(
  `SELECT jsonb_build_array(reported_subtitle, reported_image_url, reported_image_credit, reported_wikipedia_url) AS reported,
          jsonb_build_array(accepted_subtitle, accepted_image_url, accepted_image_credit, accepted_wikipedia_url) AS accepted
     FROM source_records WHERE id = $1`, [id],
)).rows[0];
const NOTHING = [null, null, null, null];
const OWN_READING = [null, OWN_PICTURE, CREDIT, null];
const WIDER_READING = ['Roman colony', WIDER_PICTURE, CREDIT, 'https://en.wikipedia.org/wiki/A_colony'];

/** The run's pass over the part: its reference resolved to the wider item, and that item's contents. */
async function runPass(): Promise<void> {
  await writeLineItems(SITE, [{ ref: '9944-001', item: WIDER }]);
  await writeComponentContents(SITE, [{
    ref: '9944-001', imageUrl: WIDER_PICTURE, imageCredit: CREDIT, subtitle: 'Roman colony', articleUrl: 'https://en.wikipedia.org/wiki/A_colony', websiteUrl: null,
  }], RUN);
}

const OWN_CONTENT = { imageUrl: OWN_PICTURE, credit: CREDIT, description: null, articleUrl: null, websiteUrl: null };
const caller = () => ({ id: curatorId, role: 'admin' }) as Express.User;

beforeEach(async () => {
  vi.mocked(readOutlinesAfterCommit).mockClear();
  await clear();
  curatorId = (await pool.query<{ id: number }>(
    `INSERT INTO users (uuid, display_name, role) VALUES ($1, 'A curator', 'admin') RETURNING id`, [CURATOR],
  )).rows[0].id;
  await pool.query(
    `INSERT INTO experiences (id, name, location) VALUES ($1, 'Limes fixture', ST_SetSRID(ST_MakePoint(6.95, 50.93), 4326))`,
    [SITE],
  );
  await pool.query(
    `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at)
     SELECT $1, s.kind_id, s.id, '9944', 'auto', NOW() FROM experience_sources s WHERE s.id = 1`,
    [SITE],
  );
  await writeComponentLines(SITE, [
    { name: 'Praetorium', ref: '9944-001', lon: 6.9589, lat: 50.9381 },
    { name: 'Harbour', ref: '9944-002', lon: 6.9612, lat: 50.9370 },
  ], RUN);
  await writeLineItems(SITE, [{ ref: '9944-002', item: NEIGHBOUR }]);
  ({ record, part } = await recordOf('9944-001'));
  neighbourRecord = (await recordOf('9944-002')).record;
  await runPass();
});

afterAll(async () => {
  await clear();
  await pool.end();
});

describe("a part's item named on its own card (#1944)", () => {
  it('starts from the run: the wider item, its picture and its subtitle', async () => {
    expect(await stored()).toEqual({
      item: WIDER, chosen: false, image_url: WIDER_PICTURE, subtitle: 'Roman colony', article: 'https://en.wikipedia.org/wiki/A_colony',
    });
  });

  it("gives the part another item: its picture follows, what it does not give goes, and the run's next pass leaves it", async () => {
    const outcome = await setPartItemUnderLock({ partId: part, recordId: record, answerer: SITE }, curatorId, null, { item: OWN, shown: WIDER }, OWN_CONTENT);

    expect(outcome).toEqual({ recordId: record, item: OWN, was: WIDER, fields: ['image_url', 'subtitle', 'metadata.wikipediaUrl'] });
    expect(await stored()).toEqual({ item: OWN, chosen: true, image_url: OWN_PICTURE, subtitle: null, article: null });
    await runPass();
    expect(await stored()).toEqual({ item: OWN, chosen: true, image_url: OWN_PICTURE, subtitle: null, article: null });

    const log = await pool.query<{ action: string; details: Record<string, unknown> }>(
      'SELECT action, details FROM experience_curation_log WHERE experience_id = $1', [part],
    );
    expect(log.rows).toEqual([{
      action: 'identifier_settled',
      details: {
        scheme: 'wikidata', value: OWN, verdict: 'identifies',
        part: { recordId: record, site: 'Limes fixture', ref: '9944-001', replaced: WIDER, fields: ['image_url', 'subtitle', 'metadata.wikipediaUrl'] },
      },
    }]);
  });

  it("keeps what the named item gives as the record's accepted reading, and empties it as the item is handed back (#3350)", async () => {
    expect(await readingOf(record)).toEqual({ reported: WIDER_READING, accepted: WIDER_READING });
    await setPartItemUnderLock({ partId: part, recordId: record, answerer: SITE }, curatorId, null, { item: OWN, shown: WIDER }, OWN_CONTENT);
    expect(await readingOf(record)).toEqual({ reported: OWN_READING, accepted: OWN_READING });
    await runPass();
    expect(await readingOf(record)).toEqual({ reported: OWN_READING, accepted: OWN_READING });

    await releasePartItem({ params: { id: part, recordId: record }, body: { shown: OWN }, caller: caller() });
    expect(await readingOf(record)).toEqual({ reported: NOTHING, accepted: NOTHING });
    await runPass();
    expect(await readingOf(record)).toEqual({ reported: WIDER_READING, accepted: WIDER_READING });
  });

  it('keeps what the named item gives while the line is off the list, and after it returns (#3350)', async () => {
    await setPartItemUnderLock({ partId: part, recordId: record, answerer: SITE }, curatorId, null, { item: OWN, shown: WIDER }, OWN_CONTENT);
    const praetorium = { name: 'Praetorium', ref: '9944-001', lon: 6.9589, lat: 50.9381 };
    const others = [{ name: 'Harbour', ref: '9944-002', lon: 6.9612, lat: 50.9370 }, { name: 'Wall', ref: '9944-003', lon: 6.9571, lat: 50.9412 }];
    await writeComponentLines(SITE, others, RUN);
    expect(await readingOf(record)).toEqual({ reported: OWN_READING, accepted: OWN_READING });
    await writeComponentLines(SITE, [praetorium, ...others], RUN);
    await runPass();
    expect(await readingOf(record)).toEqual({ reported: OWN_READING, accepted: OWN_READING });
  });

  it("gives the other site's record of the same item the same reading, and leaves it there when this one is handed back (#3350)", async () => {
    const other = await secondSiteLine();
    await pool.query(`UPDATE source_records SET wikidata_items = ARRAY[$2]::text[] WHERE id = $1`, [other, OWN]);
    await setPartItemUnderLock({ partId: part, recordId: record, answerer: SITE }, curatorId, null, { item: OWN, shown: WIDER }, OWN_CONTENT);
    expect(await readingOf(other)).toEqual({ reported: OWN_READING, accepted: OWN_READING });

    await releasePartItem({ params: { id: part, recordId: record }, body: { shown: OWN }, caller: caller() });
    expect(await readingOf(record)).toEqual({ reported: NOTHING, accepted: NOTHING });
    expect(await readingOf(other)).toEqual({ reported: OWN_READING, accepted: OWN_READING });
  });

  it('accepts a held value of the item once it is published, a picture with its credit (#3350)', async () => {
    const written = await inTransaction(async client => {
      const site = await lockExperience(client, SITE);
      return writeHeldLineFields(client, site!.lock, record, [{ field: 'image_url', value: OWN_PICTURE }]);
    });
    expect(written).toEqual({ keptOut: [] });
    const published = ['Roman colony', OWN_PICTURE, null, 'https://en.wikipedia.org/wiki/A_colony'];
    expect(await readingOf(record)).toEqual({ reported: published, accepted: published });
  });

  it("follows the named item in the website too, which the run leaves, and lets go of it with the item (#3650)", async () => {
    const website = async () => (await pool.query<{ website: string | null }>("SELECT metadata ->> 'website' AS website FROM experiences WHERE id = $1", [part])).rows[0].website;
    const name = (item: string | null, shown: string | null, websiteUrl: string | null) => setPartItemUnderLock(
      { partId: part, recordId: record, answerer: SITE }, curatorId, null, { item, shown },
      { imageUrl: null, credit: null, description: null, articleUrl: null, websiteUrl },
    );
    const runReads = () => writeComponentContents(SITE, [{
      ref: '9944-001', imageUrl: null, imageCredit: null, subtitle: null, articleUrl: null, websiteUrl: 'https://colony.example/',
    }], RUN);
    await runReads();
    expect(await website()).toBe('https://colony.example/');

    expect((await name(OWN, WIDER, 'https://praetorium.example/')).fields).toContain('metadata.website');
    expect(await website()).toBe('https://praetorium.example/');
    await runReads();
    expect(await website()).toBe('https://praetorium.example/');

    expect((await name(null, OWN, null)).fields).toEqual(['metadata.website']);
    expect(await website()).toBeNull();

    // A curator's own is kept whatever item is named, and the card says so.
    await pool.query(`UPDATE experiences SET metadata = metadata || '{"website": "https://curator.example/"}', curated_fields = '{metadata.website}' WHERE id = $1`, [part]);
    await name(OWN, null, 'https://praetorium.example/');
    expect(await website()).toBe('https://curator.example/');
    expect((await getPartItems({ params: { id: part }, caller: caller() })).keeps).toEqual([{ field: 'metadata.website', because: 'curator' }]);
  });

  it('shows and accepts a held website once it is published, and a held going of one (#3650)', async () => {
    const website = async () => (await pool.query<{ shown: string | null; accepted: string | null }>(
      `SELECT e.metadata ->> 'website' AS shown, rec.accepted_website AS accepted
         FROM source_records rec JOIN experiences e ON e.id = rec.experience_id WHERE rec.id = $1`, [record],
    )).rows[0];
    for (const value of ['https://praetorium.example/', null]) {
      await inTransaction(async client => {
        const site = await lockExperience(client, SITE);
        return writeHeldLineFields(client, site!.lock, record, [{ field: 'metadata.website', value }]);
      });
      expect(await website()).toEqual({ shown: value, accepted: value });
    }
  });

  it('takes the item off: the part holds nothing, and the run does not put the item back', async () => {
    await setPartItemUnderLock({ partId: part, recordId: record, answerer: SITE }, curatorId, null, { item: null, shown: WIDER },
      { imageUrl: null, credit: null, description: null, articleUrl: null, websiteUrl: null });

    expect(await stored()).toEqual({ item: null, chosen: true, image_url: null, subtitle: null, article: null });
    await runPass();
    expect(await stored()).toEqual({ item: null, chosen: true, image_url: null, subtitle: null, article: null });
  });

  it("hands the item back to the run, whose next pass writes its item and contents again", async () => {
    await setPartItemUnderLock({ partId: part, recordId: record, answerer: SITE }, curatorId, null, { item: OWN, shown: WIDER }, OWN_CONTENT);

    const outcome = await releasePartItem({ params: { id: part, recordId: record }, body: { shown: OWN }, caller: caller() });

    expect(outcome).toEqual({ recordId: record, item: null, was: OWN, fields: ['image_url'] });
    expect(await stored()).toMatchObject({ item: null, chosen: false, image_url: null });
    // The outline the item gave the part is read again once the release has committed (#3293).
    expect(readOutlinesAfterCommit).toHaveBeenCalledWith([part]);
    await runPass();
    expect(await stored()).toEqual({
      item: WIDER, chosen: false, image_url: WIDER_PICTURE, subtitle: 'Roman colony', article: 'https://en.wikipedia.org/wiki/A_colony',
    });
  });

  it("takes back a curator's earlier word on the item named here, which the registry would read over the record", async () => {
    await pool.query(
      `INSERT INTO place_identifier_verdicts (experience_id, scheme, value, verdict, curator_id) VALUES ($1, 'wikidata', $2, 'removed', $3)`,
      [part, OWN, curatorId],
    );

    await setPartItemUnderLock({ partId: part, recordId: record, answerer: SITE }, curatorId, null, { item: OWN, shown: WIDER }, OWN_CONTENT);

    const words = await pool.query('SELECT 1 FROM place_identifier_verdicts WHERE experience_id = $1', [part]);
    expect(words.rowCount).toBe(0);
    expect((await stored()).item).toBe(OWN);
  });

  it('refuses a save Wikidata or Commons did not answer for, leaving the part as it was', async () => {
    const save = () => setPartItem({ params: { id: part, recordId: record }, body: { item: OWN, shown: WIDER }, caller: caller() });
    const own = { image: OWN_PICTURE, description: null, article: null, website: null, label: 'Praetorium', point: null };

    vi.mocked(contentsOf).mockRejectedValueOnce(new Error('429 Too Many Requests'));
    await expect(save()).rejects.toMatchObject({ statusCode: 503 });
    vi.mocked(contentsOf).mockResolvedValueOnce(new Map());
    await expect(save()).rejects.toMatchObject({ statusCode: 404 });
    vi.mocked(contentsOf).mockResolvedValueOnce(new Map([[OWN, own]]));
    vi.mocked(fetchOneCommonsCredit).mockResolvedValueOnce(null);
    await expect(save()).rejects.toMatchObject({ statusCode: 503 });
    expect(await stored()).toEqual({
      item: WIDER, chosen: false, image_url: WIDER_PICTURE, subtitle: 'Roman colony', article: 'https://en.wikipedia.org/wiki/A_colony',
    });

    vi.mocked(contentsOf).mockResolvedValueOnce(new Map([[OWN, own]]));
    vi.mocked(fetchOneCommonsCredit).mockResolvedValueOnce(CREDIT);
    await save();
    expect(await stored()).toEqual({ item: OWN, chosen: true, image_url: OWN_PICTURE, subtitle: null, article: null });
  });

  it('names an item whose picture Commons no longer holds as an item with no picture', async () => {
    vi.mocked(contentsOf).mockResolvedValueOnce(new Map([[OWN, { image: OWN_PICTURE, description: null, article: null, website: null, label: 'Praetorium', point: null }]]));
    vi.mocked(fetchOneCommonsCredit).mockResolvedValueOnce('missing');
    await setPartItem({ params: { id: part, recordId: record }, body: { item: OWN, shown: WIDER }, caller: caller() });
    expect(await stored()).toEqual({ item: OWN, chosen: true, image_url: null, subtitle: null, article: null });
    // The area carrying the item named may be the part's outline: read once the save has committed (#3293).
    expect(readOutlinesAfterCommit).toHaveBeenCalledWith([part]);
  });

  it('asks for no outline when a save is refused', async () => {
    vi.mocked(contentsOf).mockResolvedValueOnce(new Map([[NEIGHBOUR, { image: null, description: null, article: null, website: null, label: 'Harbour', point: null }]]));
    await expect(setPartItem({ params: { id: part, recordId: record }, body: { item: NEIGHBOUR, shown: WIDER }, caller: caller() }))
      .rejects.toMatchObject({ statusCode: 409 });
    expect(readOutlinesAfterCommit).not.toHaveBeenCalled();
  });

  it("leaves a candidate a curator refused in the queue refused when the item named on the card goes back to the run", async () => {
    await pool.query(
      `INSERT INTO experience_component_item_proposals (record_id, wikidata_item, item_label, distance_m, name_similarity, exact, basis, answer, answered_by, answered_at)
       VALUES ($1, $2, 'Praetorium', 40, 0.9, false, 'near', 'refused', $3, NOW())`,
      [record, OWN, curatorId],
    );
    await setPartItemUnderLock({ partId: part, recordId: record, answerer: SITE }, curatorId, null, { item: OWN, shown: WIDER }, OWN_CONTENT);
    await releasePartItem({ params: { id: part, recordId: record }, body: { shown: OWN }, caller: caller() });

    const answer = await pool.query('SELECT answer FROM experience_component_item_proposals WHERE record_id = $1', [record]);
    expect(answer.rows).toEqual([{ answer: 'refused' }]);
  });

  /** A second site whose line is the same part, as a merge of the two parts leaves it: answers that line's record. */
  async function secondSiteLine(): Promise<number> {
    await pool.query(`INSERT INTO experiences (id, name, location) VALUES ($1, 'Limes fixture, second site', ST_SetSRID(ST_MakePoint(6.95, 50.93), 4326))`, [OTHER_SITE]);
    await pool.query(
      `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at)
       SELECT $1, s.kind_id, s.id, '9945', 'auto', NOW() FROM experience_sources s WHERE s.id = 1`, [OTHER_SITE],
    );
    await writeComponentLines(OTHER_SITE, [{ name: 'Praetorium', ref: '9945-001', lon: 6.9589, lat: 50.9381 }], RUN);
    const moved = await pool.query<{ id: number }>(
      `UPDATE source_records SET experience_id = $1 WHERE source_id = 10 AND whole_id = $2 AND external_id = '9945-001' RETURNING id`, [part, OTHER_SITE],
    );
    return moved.rows[0].id;
  }

  it("gives the part its other site's chosen item when one of two records holding a curator's choice is handed back", async () => {
    const other = await secondSiteLine();
    await setPartItemUnderLock({ partId: part, recordId: record, answerer: SITE }, curatorId, null, { item: OWN, shown: WIDER }, OWN_CONTENT);
    // The other site's record holds a curator's choice of its own: the wider item.
    await pool.query(
      `UPDATE source_records SET wikidata_items = ARRAY[$2]::text[], curated_fields = array_append(curated_fields, 'wikidata_items') WHERE id = $1`,
      [other, WIDER],
    );
    vi.mocked(contentsOf).mockResolvedValueOnce(new Map([[WIDER, {
      image: WIDER_PICTURE, description: 'Roman colony', article: 'https://en.wikipedia.org/wiki/A_colony', website: null, label: 'Colonia', point: null,
    }]]));
    vi.mocked(fetchOneCommonsCredit).mockResolvedValueOnce(CREDIT);

    await releasePartItem({ params: { id: part, recordId: record }, body: { shown: OWN }, caller: caller() });

    expect(await stored()).toEqual({
      item: null, chosen: false, image_url: WIDER_PICTURE, subtitle: 'Roman colony', article: 'https://en.wikipedia.org/wiki/A_colony',
    });
  });

  it("says a take-back from the history changed the part's fields to the other site's choice, rather than took them off", async () => {
    const other = await secondSiteLine();
    await setPartItemUnderLock({ partId: part, recordId: record, answerer: SITE }, curatorId, null, { item: OWN, shown: WIDER }, OWN_CONTENT);
    await pool.query(
      `UPDATE source_records SET wikidata_items = ARRAY[$2]::text[], curated_fields = array_append(curated_fields, 'wikidata_items') WHERE id = $1`,
      [other, WIDER],
    );
    vi.mocked(contentsOf).mockResolvedValueOnce(new Map([[WIDER, {
      image: WIDER_PICTURE, description: 'Roman colony', article: 'https://en.wikipedia.org/wiki/A_colony', website: null, label: 'Colonia', point: null,
    }]]));
    vi.mocked(fetchOneCommonsCredit).mockResolvedValueOnce(CREDIT);

    const outcome = await takeBackRecordItemUnderLock(record, SITE, curatorId, null, OWN, await readRemainingChoice(record, pool));

    expect(outcome.result).toEqual({
      recordId: record, item: OWN, cleared: [], followed: ['image_url', 'description', 'metadata.wikipediaUrl'],
    });
    const log = await pool.query<{ details: Record<string, unknown> }>(
      `SELECT details FROM experience_curation_log WHERE action = 'component_item_taken_back' AND experience_id = $1 ORDER BY id DESC LIMIT 1`, [SITE],
    );
    expect(log.rows[0].details).toMatchObject({ cleared: [], followed: ['image_url', 'description', 'metadata.wikipediaUrl'] });
    expect(await stored()).toMatchObject({ item: null, chosen: false, image_url: WIDER_PICTURE });
  });

  it("clears the part's fields when the other site's record holds a curator's choice of no item", async () => {
    const other = await secondSiteLine();
    await setPartItemUnderLock({ partId: part, recordId: record, answerer: SITE }, curatorId, null, { item: OWN, shown: WIDER }, OWN_CONTENT);
    await pool.query(
      `UPDATE source_records SET wikidata_items = NULL, curated_fields = array_append(curated_fields, 'wikidata_items') WHERE id = $1`, [other],
    );
    await releasePartItem({ params: { id: part, recordId: record }, body: { shown: OWN }, caller: caller() });
    expect(await stored()).toEqual({ item: null, chosen: false, image_url: null, subtitle: null, article: null });
  });

  it("keeps another site's run off the part's fields while its record in this site holds a curator's choice", async () => {
    await secondSiteLine();
    await setPartItemUnderLock({ partId: part, recordId: record, answerer: SITE }, curatorId, null, { item: OWN, shown: WIDER }, OWN_CONTENT);
    await writeComponentContents(OTHER_SITE, [{
      ref: '9945-001', imageUrl: WIDER_PICTURE, imageCredit: CREDIT, subtitle: 'Roman colony', articleUrl: 'https://en.wikipedia.org/wiki/A_colony', websiteUrl: null,
    }], RUN);

    expect(await stored()).toEqual({ item: OWN, chosen: true, image_url: OWN_PICTURE, subtitle: null, article: null });
  });

  it("refuses a release whose other site's choice changed between the read and the lock, writing nothing", async () => {
    const other = await secondSiteLine();
    await setPartItemUnderLock({ partId: part, recordId: record, answerer: SITE }, curatorId, null, { item: OWN, shown: WIDER }, OWN_CONTENT);
    await pool.query(
      `UPDATE source_records SET wikidata_items = ARRAY[$2]::text[], curated_fields = array_append(curated_fields, 'wikidata_items') WHERE id = $1`,
      [other, WIDER],
    );
    // The other site's curator takes their item off while this release reads the one it would follow.
    vi.mocked(contentsOf).mockImplementationOnce(async () => {
      await pool.query('UPDATE source_records SET wikidata_items = NULL WHERE id = $1', [other]);
      return new Map([[WIDER, { image: WIDER_PICTURE, description: 'Roman colony', article: null, website: null, label: 'Colonia', point: null }]]);
    });
    vi.mocked(fetchOneCommonsCredit).mockResolvedValueOnce(CREDIT);

    await expect(releasePartItem({ params: { id: part, recordId: record }, body: { shown: OWN }, caller: caller() }))
      .rejects.toMatchObject({ statusCode: 409 });
    expect(await stored()).toEqual({ item: OWN, chosen: true, image_url: OWN_PICTURE, subtitle: null, article: null });
  });

  it("offers no other site's choice to follow on a part with a kind of its own, whose fields a release keeps", async () => {
    const other = await secondSiteLine();
    await pool.query(
      `UPDATE source_records SET wikidata_items = ARRAY[$2]::text[], curated_fields = array_append(curated_fields, 'wikidata_items') WHERE id = $1`,
      [other, WIDER],
    );
    const shown = async () => (await getPartItems({ params: { id: part }, caller: caller() })).records.find(row => row.recordId === record);
    expect((await shown())?.otherChoice).toMatchObject({ item: WIDER });
    await pool.query(
      `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at)
       SELECT $1, s.kind_id, s.id, 'Q99449', 'auto', NOW() FROM experience_sources s WHERE s.id = 4`, [part],
    );
    expect((await shown())?.otherChoice).toBeNull();
  });

  it('names the other part of the site its item holds, which the card warns about, until a curator answers for the item', async () => {
    const holds = async () => (await getPartItems({ params: { id: part }, caller: caller() }))
      .records.find(row => row.recordId === record)?.holds;
    expect(await holds()).toEqual([]);
    // The colony has the harbour's item as its part, as Q23048 the Roman city holds Köln-Deutz's.
    await pool.query(
      `INSERT INTO workbench.wikidata_claims (subject, property, statement_id, rank, value_item, value)
       VALUES ($1, 'P527', $1 || '-P527-' || $2, 0, $2, to_jsonb($2::text))`, [WIDER, NEIGHBOUR],
    );
    try {
      expect(await holds()).toEqual([{ ref: '9944-002', name: 'Harbour' }]);
      // A curator's word that the colony only refers to the part answers for it, and so does a choice of it.
      await pool.query(
        `INSERT INTO place_identifier_verdicts (experience_id, scheme, value, verdict, curator_id) VALUES ($1, 'wikidata', $2, 'refers', $3)`,
        [part, WIDER, curatorId],
      );
      expect(await holds()).toEqual([]);
      await pool.query('DELETE FROM place_identifier_verdicts WHERE experience_id = $1', [part]);
      await pool.query(
        `UPDATE source_records SET curated_fields = array_append(curated_fields, 'wikidata_items') WHERE id = $1`, [record],
      );
      expect(await holds()).toEqual([]);
    } finally {
      await pool.query(`DELETE FROM workbench.wikidata_claims WHERE subject = $1`, [WIDER]);
    }
  });

  it('writes no field on a release in a site the part was taken out of, and says it cleared none', async () => {
    await pool.query(
      `INSERT INTO source_records (experience_id, whole_id, source_id, external_id, admission, curated_fields, curation_state, published_at)
       VALUES ($1, $2, 11, 'curator-' || $3::int || '-9944', 'refused', ARRAY['admission']::varchar[], 'verified', NOW())`, [part, SITE, curatorId],
    );
    const cleared = await inTransaction(async client => {
      const site = await lockExperience(client, SITE);
      return releaseRecordItem(client, site!.lock, record);
    });
    expect(cleared).toEqual([]);
    expect(await stored()).toMatchObject({ image_url: WIDER_PICTURE, subtitle: 'Roman colony' });
  });

  it("keeps a held subtitle published after a curator's choice of the part's item off the part, and says so", async () => {
    await setPartItemUnderLock({ partId: part, recordId: record, answerer: SITE }, curatorId, null, { item: OWN, shown: WIDER }, OWN_CONTENT);
    const written = await inTransaction(async client => {
      const site = await lockExperience(client, SITE);
      return writeHeldLineFields(client, site!.lock, record, [{ field: 'subtitle', value: 'Roman colony' }]);
    });
    expect(written).toEqual({ keptOut: ['subtitle'] });
    expect(await stored()).toEqual({ item: OWN, chosen: true, image_url: OWN_PICTURE, subtitle: null, article: null });
    expect(await readingOf(record)).toEqual({ reported: OWN_READING, accepted: OWN_READING });
  });

  it("refuses a release that starts while another site's curator is saving a choice on the part, writing nothing", async () => {
    const other = await secondSiteLine();
    await setPartItemUnderLock({ partId: part, recordId: record, answerer: SITE }, curatorId, null, { item: OWN, shown: WIDER }, OWN_CONTENT);
    const saving = await pool.connect();
    try {
      await saving.query('BEGIN');
      const otherSite = await lockExperience(saving, OTHER_SITE);
      expect((await setPartRecordItem(saving, otherSite!.lock, other, null, await readItemContent(null))).recorded).toBe(true);
      // The release reads no other choice, then waits on the part's row the save holds.
      const releasing = releasePartItem({ params: { id: part, recordId: record }, body: { shown: OWN }, caller: caller() });
      await new Promise(resolve => setTimeout(resolve, 200));
      await saving.query('COMMIT');
      await expect(releasing).rejects.toMatchObject({ statusCode: 409 });
    } finally {
      saving.release();
    }
    // This record keeps its choice, and the part holds what the other site's choice of no item left it.
    expect(await stored()).toEqual({ item: OWN, chosen: true, image_url: null, subtitle: null, article: null });
  });

  it('leaves the part to the run when the only other choice is in a site the part was taken out of', async () => {
    const other = await secondSiteLine();
    await pool.query(
      `UPDATE source_records SET wikidata_items = NULL, curated_fields = array_append(curated_fields, 'wikidata_items') WHERE id = $1`, [other],
    );
    await pool.query(
      `INSERT INTO source_records (experience_id, whole_id, source_id, external_id, admission, curated_fields, curation_state, published_at)
       VALUES ($1, $2, 11, 'curator-' || $3::int || '-9944', 'refused', ARRAY['admission']::varchar[], 'verified', NOW())`, [part, OTHER_SITE, curatorId],
    );
    expect((await pool.query('SELECT 1 FROM experience_parts WHERE whole_id = $1 AND part_id = $2', [OTHER_SITE, part])).rowCount).toBe(0);

    await writeComponentContents(SITE, [{
      ref: '9944-001', imageUrl: OWN_PICTURE, imageCredit: CREDIT, subtitle: 'Praetorium', articleUrl: 'https://en.wikipedia.org/wiki/Praetorium', websiteUrl: null,
    }], RUN);

    expect(await stored()).toMatchObject({ item: WIDER, chosen: false, image_url: OWN_PICTURE, subtitle: 'Praetorium' });
  });

  it("keeps a run's write off a part whose record took a curator's choice after the run read it", async () => {
    await secondSiteLine();
    await setPartItemUnderLock({ partId: part, recordId: record, answerer: SITE }, curatorId, null, { item: OWN, shown: WIDER }, OWN_CONTENT);
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const locked = await lockExperience(client, OTHER_SITE);
      const written = await writePartPlaceFields(client, locked!.lock, [{ partId: part, fields: { subtitle: 'Roman colony' } }], { unlessChosen: true });
      await client.query('COMMIT');
      expect(written).toEqual([]);
    } finally {
      client.release();
    }
    expect((await stored()).subtitle).toBeNull();
  });

  it("makes a run's write that starts while a curator's choice is being saved wait for it, and then leave the part", async () => {
    await secondSiteLine();
    const curator = await pool.connect();
    const run = await pool.connect();
    try {
      await curator.query('BEGIN');
      const site = await lockExperience(curator, SITE);
      await setPartRecordItem(curator, site!.lock, record, null, await readItemContent(null));
      await run.query('BEGIN');
      const other = await lockExperience(run, OTHER_SITE);
      // The run's write starts before the choice commits, so it waits on the part's row.
      const writing = writePartPlaceFields(run, other!.lock, [{ partId: part, fields: { subtitle: 'Roman colony' } }], { unlessChosen: true });
      await new Promise(resolve => setTimeout(resolve, 200));
      await curator.query('COMMIT');
      expect(await writing).toEqual([]);
      await run.query('COMMIT');
    } finally {
      curator.release();
      run.release();
    }
    expect(await stored()).toMatchObject({ item: null, chosen: true, subtitle: null });
  });

  it("leaves the reading of a record whose part took a curator's choice while the run was reading it (#3350)", async () => {
    const other = await secondSiteLine();
    const curator = await pool.connect();
    try {
      await curator.query('BEGIN');
      const site = await lockExperience(curator, SITE);
      await setPartRecordItem(curator, site!.lock, record, OWN, OWN_CONTENT);
      // The other site's run compares the part before the choice commits, so it waits on the part's row.
      const running = writeComponentContents(OTHER_SITE, [{
        ref: '9945-001', imageUrl: WIDER_PICTURE, imageCredit: CREDIT, subtitle: 'Roman colony', articleUrl: null, websiteUrl: null,
      }], RUN);
      await new Promise(resolve => setTimeout(resolve, 200));
      await curator.query('COMMIT');
      expect(await running).toEqual([]);
    } finally {
      curator.release();
    }
    expect(await readingOf(other)).toEqual({ reported: NOTHING, accepted: NOTHING });
    expect(await stored()).toMatchObject({ item: OWN, chosen: true, image_url: OWN_PICTURE });
  });

  it("reads the part after a run's write that held its row, so the item named clears what that run wrote", async () => {
    await secondSiteLine();
    await inTransaction(async client => {
      const site = await lockExperience(client, SITE);
      await writePartPlaceFields(client, site!.lock, [{ partId: part, fields: { subtitle: null } }]);
    });
    const run = await pool.connect();
    const curator = await pool.connect();
    try {
      await run.query('BEGIN');
      const other = await lockExperience(run, OTHER_SITE);
      expect(await writePartPlaceFields(run, other!.lock, [{ partId: part, fields: { subtitle: 'Roman colony' } }], { unlessChosen: true }))
        .toEqual([part]);
      // The curator names an item that states no description while the run still holds the part's row.
      await curator.query('BEGIN');
      const site = await lockExperience(curator, SITE);
      const saving = setPartRecordItem(curator, site!.lock, record, OWN, OWN_CONTENT);
      await new Promise(resolve => setTimeout(resolve, 200));
      await run.query('COMMIT');
      expect((await saving).recorded).toBe(true);
      await curator.query('COMMIT');
    } finally {
      run.release();
      curator.release();
    }
    expect(await stored()).toMatchObject({ item: OWN, chosen: true, subtitle: null });
  });

  it('refuses an item another part already is, and a card read before a change, writing nothing', async () => {
    await expect(setPartItemUnderLock({ partId: part, recordId: record, answerer: SITE }, curatorId, null, { item: NEIGHBOUR, shown: WIDER }, OWN_CONTENT))
      .rejects.toMatchObject({ statusCode: 409, body: { error: expect.stringContaining(`${NEIGHBOUR} is already Harbour`) } });
    await expect(setPartItemUnderLock({ partId: part, recordId: record, answerer: SITE }, curatorId, null, { item: OWN, shown: 'Q1' }, OWN_CONTENT))
      .rejects.toMatchObject({ statusCode: 409 });
    expect((await stored()).item).toBe(WIDER);
    expect(neighbourRecord).toBeGreaterThan(0);
  });
});
