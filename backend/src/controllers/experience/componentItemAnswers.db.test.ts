import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { pool } from '../../db/index.js';
import { claimedSql } from '../../db/claims.js';
import { writeComponentLines, writeLineItems } from '../../services/sync/componentLineWriter.js';
import { writeComponentContents } from '../../services/sync/componentContentWriter.js';
import { contentsOf } from '../../services/sync/componentItemQueries.js';
import {
  answerComponentItems, answerComponentItemsUnderLock, componentItemsSourceIds, openCandidates,
} from './componentItemController.js';
import { queryComponentItems } from './reviewQueueComponentItems.js';

/**
 * A curator's answer to the candidate Wikidata items of a serial site's
 * components (#1272), executed against PostgreSQL.
 *
 * The fixture is a stretch of the Dacian frontier as the finder leaves it:
 * three components, Bologa with two candidates — the fort of Bologa, the same
 * name 20 m off, and a nearby tower with a name half alike — Buciumi with one,
 * and a third line already resolved by its reference, which is asked nothing.
 * Each component is a part of the site, as the run parts a site of several
 * lines, and is asked about by its record in the site (a candidate is that
 * record and an item), so what a confirmed item gives a component lands on its
 * part's row (ADR-0156 decision 3) and the item on the record (ADR-0200).
 */

// What an item gives a component is read from Wikidata; here it reads nothing,
// and the spec asks which items the answer asked for.
vi.mock('../../services/sync/componentItemQueries.js', async importOriginal => ({
  ...await importOriginal<typeof import('../../services/sync/componentItemQueries.js')>(),
  contentsOf: vi.fn(async () => new Map()),
}));

const SITE = 9850;
const CURATOR = '00000000-0000-4000-8000-000000009850';
const BOLOGA_FORT = 'Q98501';
const BOLOGA_TOWER = 'Q98502';
const BUCIUMI_FORT = 'Q98503';
// A second item named like Bologa's fort, beside it: a rival for the component.
const RIVAL_FORT = 'Q98504';
const RESOLVED = 'Q98509';
// Another World Heritage site in the catalogue, and its Wikidata item (#1944).
const OTHER_SITE = 9851;
const OTHER_SITE_ITEM = 'Q98519';
const PICTURE = 'http://commons.wikimedia.org/wiki/Special:FilePath/Castrul%20Bologa.jpg';
const CREDIT = { author: 'A photographer', license: 'CC BY-SA 4.0', licenseUrl: null, detailsUrl: null };

let curatorId = 0;
let membershipId = 0;
let records: Record<string, number> = {};
let parts: Record<string, number> = {};
let proposals: Record<string, number> = {};

async function clear(): Promise<void> {
  await pool.query('DELETE FROM experiences WHERE id IN (SELECT part_id FROM experience_parts WHERE whole_id = $1)', [SITE]);
  await pool.query('DELETE FROM experience_curation_log WHERE experience_id = $1', [SITE]);
  await pool.query('DELETE FROM experiences WHERE id = ANY($1::int[])', [[SITE, OTHER_SITE]]);
  await pool.query('DELETE FROM users WHERE uuid = $1', [CURATOR]);
}

async function proposal(recordId: number, item: string, label: string, metres: number, similarity: number, exact: boolean,
  at: [lat: number, lon: number] | null = null): Promise<number> {
  const row = await pool.query<{ id: number }>(
    `INSERT INTO experience_component_item_proposals
            (record_id, wikidata_item, item_label, distance_m, name_similarity, exact, basis, item_location)
     VALUES ($1, $2, $3, $4, $5, $6, 'near',
             CASE WHEN $7::float8 IS NULL THEN NULL ELSE ST_SetSRID(ST_MakePoint($7, $8), 4326) END) RETURNING id`,
    [recordId, item, label, metres, similarity, exact, at?.[1] ?? null, at?.[0] ?? null],
  );
  return row.rows[0].id;
}

/** The part the run made of the line under `ref`, and its record in the site. */
async function partOf(ref: string): Promise<{ part: number; record: number }> {
  const row = await pool.query<{ part: number; record: number }>(
    `SELECT rec.experience_id AS part, rec.id AS record FROM source_records rec
      WHERE rec.source_id = 10 AND rec.whole_id = $1 AND rec.external_id = $2`, [SITE, ref],
  );
  return row.rows[0];
}

/** What a component holds: its item and the curator's claim on it, off its record, and its part's picture and line. */
const stored = async (recordId: number) => (await pool.query<{
  wikidata_item: string | null; claimed: boolean; image_url: string | null; credit: unknown; description: string | null;
}>(
  `SELECT rec.wikidata_items[1] AS wikidata_item, ${claimedSql('rec', 'wikidata_items')} AS claimed,
          part.image_url, part.metadata -> 'imageCredit' AS credit, part.subtitle AS description
     FROM source_records rec JOIN experiences part ON part.id = rec.experience_id WHERE rec.id = $1`, [recordId],
)).rows[0];

const answersOf = async () => (await pool.query<{ id: number; answer: string | null; answered_by: number | null }>(
  `SELECT p.id, p.answer, p.answered_by FROM experience_component_item_proposals p
     JOIN source_records rec ON rec.id = p.record_id
    WHERE rec.whole_id = $1 ORDER BY p.id`, [SITE],
)).rows;

const key = (record: string, item: string) => ({ recordId: records[record], item });

const card = async () => (await queryComponentItems([SITE])).rows[0];

const content = (image: string | null, credit: typeof CREDIT | null) => new Map([
  [BOLOGA_FORT, { imageUrl: image, credit, description: 'Roman fort in Cluj County, Romania', articleUrl: null, websiteUrl: null }],
]);

beforeEach(async () => {
  await clear();
  curatorId = (await pool.query<{ id: number }>(
    `INSERT INTO users (uuid, display_name, role) VALUES ($1, 'A curator', 'curator') RETURNING id`, [CURATOR],
  )).rows[0].id;
  await pool.query(
    `INSERT INTO experiences (id, name, location)
     VALUES ($1, 'Component answers fixture', ST_SetSRID(ST_MakePoint(22.87, 46.88), 4326))`,
    [SITE],
  );
  membershipId = (await pool.query<{ id: number }>(
    `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at)
     SELECT $1, s.kind_id, s.id, '9850', 'auto', NOW() FROM experience_sources s WHERE s.id = 1 RETURNING id`,
    [SITE],
  )).rows[0].id;
  // Each component a part of the site, as the run leaves a site of several
  // lines, and the third resolved by its reference, on its part's record.
  await writeComponentLines(SITE, [
    { name: 'Bologa', ref: '9850-001', lat: 46.8853, lon: 22.8752 },
    { name: 'Buciumi', ref: '9850-002', lat: 47.0383, lon: 23.0581 },
    { name: 'Resolved', ref: '9850-003', lat: 46.9, lon: 22.9 },
  ], { sourceId: 1, syncLogId: null });
  await writeLineItems(SITE, [{ ref: '9850-003', item: RESOLVED }]);
  records = {};
  parts = {};
  for (const [name, ref] of Object.entries({ bologa: '9850-001', buciumi: '9850-002', resolved: '9850-003' })) {
    const { part, record } = await partOf(ref);
    parts[name] = part;
    records[name] = record;
  }
  proposals = {
    fort: await proposal(records.bologa, BOLOGA_FORT, 'Castrul Bologa', 20, 1, true, [46.8855, 22.8753]),
    tower: await proposal(records.bologa, BOLOGA_TOWER, 'Turnul Bologa', 410, 0.52, false),
    buciumi: await proposal(records.buciumi, BUCIUMI_FORT, 'Castrul Buciumi', 35, 0.61, false, [47.0385, 23.0583]),
  };
});

afterAll(async () => {
  await clear();
  await pool.end();
});

describe("a site's candidate component items (#1272)", () => {
  it("draws the card by component, the better candidate first, and names the site's membership", async () => {
    const row = await card();
    expect(row.kind).toBe('component-items');
    expect(row.membership_id).toBe(membershipId);
    expect(row.component_items.map((c: { item: string }) => c.item)).toEqual([BOLOGA_FORT, BOLOGA_TOWER, BUCIUMI_FORT]);
    expect(row.component_items[0]).toMatchObject({
      recordId: records.bologa, placeId: parts.bologa, pointName: 'Bologa', pointRef: '9850-001',
      label: 'Castrul Bologa', distanceM: 20, similarity: 1, exact: true, basis: 'near',
      itemLatitude: 46.8855, itemLongitude: 22.8753,
    });
    expect(row.component_items[1]).toMatchObject({ itemLatitude: null, itemLongitude: null });
    expect(await componentItemsSourceIds(SITE)).toEqual([1]);
  });

  it('names the other parts of the site a candidate holds, by their item or by an item carrying their number (#1944)', async () => {
    const holdsOf = async () => Object.fromEntries((await card()).component_items
      .map((c: { item: string; holds: unknown }) => [c.item, c.holds]));
    expect(Object.values(await holdsOf())).toEqual([[], [], []]);
    const NUMBERED = 'Q98508';
    const claim = (subject: string, property: string, valueItem: string | null, value: string) => pool.query(
      `INSERT INTO workbench.wikidata_claims (subject, property, statement_id, rank, value_item, value)
       VALUES ($1, $2, $1 || '-' || $2 || '-' || $4, 0, $3, to_jsonb($4::text))`, [subject, property, valueItem, value],
    );
    try {
      // The resolved component's item names the tower its whole; an item carrying Buciumi's number names the fort.
      await claim(RESOLVED, 'P361', BOLOGA_TOWER, BOLOGA_TOWER);
      await claim(NUMBERED, 'P757', null, '9850-002');
      await claim(NUMBERED, 'P361', BOLOGA_FORT, BOLOGA_FORT);
      expect(await holdsOf()).toEqual({
        [BOLOGA_FORT]: [{ ref: '9850-002', name: 'Buciumi' }],
        [BOLOGA_TOWER]: [{ ref: '9850-003', name: 'Resolved' }],
        [BUCIUMI_FORT]: [],
      });
    } finally {
      await pool.query('DELETE FROM workbench.wikidata_claims WHERE subject = ANY($1::text[])', [[RESOLVED, NUMBERED]]);
    }
  });

  it('carries every place the site is made of, each with its own picture (#1342)', async () => {
    await pool.query(
      `UPDATE experiences SET image_url = $2, metadata = jsonb_build_object('imageCredit', $3::jsonb) WHERE id = $1`,
      [parts.buciumi, PICTURE, JSON.stringify(CREDIT)],
    );

    const row = await card();
    expect(row.site_points.map((p: { placeId: number }) => p.placeId))
      .toEqual([parts.bologa, parts.buciumi, parts.resolved]);
    expect(row.site_points[0]).toEqual({
      placeId: parts.bologa, name: 'Bologa', ref: '9850-001', latitude: 46.8853, longitude: 22.8752,
      imageUrl: null, imageCredit: null,
    });
    expect(row.site_points[1]).toMatchObject({ imageUrl: PICTURE, imageCredit: CREDIT });
  });

  it("confirms a candidate as the curator's choice with what the item gives the point, and turns another down", async () => {
    const outcome = await answerComponentItemsUnderLock(SITE, curatorId, null, [
      { ...key('bologa', BOLOGA_FORT), answer: 'accepted' },
      { ...key('buciumi', BUCIUMI_FORT), answer: 'refused' },
    ], content(PICTURE, CREDIT));

    expect(outcome.result).toEqual({ experienceId: SITE, accepted: 1, refused: 1, pictured: 1 });
    expect(await stored(records.bologa)).toEqual({
      wikidata_item: BOLOGA_FORT, claimed: true, image_url: PICTURE, credit: CREDIT,
      description: 'Roman fort in Cluj County, Romania',
    });
    // The item gives no article; what it gives is the record's reading, accepted (#3350).
    expect((await pool.query(
      `SELECT accepted_subtitle AS subtitle, accepted_image_url AS image, accepted_image_credit AS credit,
              (reported_subtitle, reported_image_url, reported_image_credit) IS NOT DISTINCT FROM
              (accepted_subtitle, accepted_image_url, accepted_image_credit) AS agrees
         FROM source_records WHERE id = $1`, [records.bologa],
    )).rows[0]).toEqual({ subtitle: 'Roman fort in Cluj County, Romania', image: PICTURE, credit: CREDIT, agrees: true });
    // The fort is the component's item now, so its other candidate is moot and goes;
    // the refusal stays, which is what keeps the candidate from coming back.
    expect(await answersOf()).toEqual([
      { id: proposals.fort, answer: 'accepted', answered_by: curatorId },
      { id: proposals.buciumi, answer: 'refused', answered_by: curatorId },
    ]);
    expect(await card()).toBeUndefined();
    const log = await pool.query(
      `SELECT action, details FROM experience_curation_log WHERE experience_id = $1`, [SITE],
    );
    expect(log.rows).toEqual([{
      action: 'component_items_answered',
      details: {
        accepted: [{ recordId: records.bologa, point: 'Bologa', item: BOLOGA_FORT, label: 'Castrul Bologa', pictured: true }],
        refused: [{ recordId: records.buciumi, point: 'Buciumi', item: BUCIUMI_FORT, label: 'Castrul Buciumi' }],
      },
    }]);
  });

  it('reads from Wikidata only the items an open candidate of this site proposes', async () => {
    vi.mocked(contentsOf).mockClear();
    await expect(answerComponentItems({
      params: { id: SITE },
      body: { answers: [
        { ...key('bologa', BOLOGA_FORT), answer: 'accepted' },
        { recordId: records.bologa, item: 'Q42', answer: 'accepted' },
        { ...key('buciumi', BOLOGA_TOWER), answer: 'accepted' },
      ] },
      caller: { id: curatorId, role: 'admin' } as Express.User,
    })).rejects.toThrow();
    expect(vi.mocked(contentsOf).mock.calls.map(([items]) => items)).toEqual([[BOLOGA_FORT]]);
  });

  it('gives a component its identity and no picture where nobody could credit the photograph', async () => {
    const outcome = await answerComponentItemsUnderLock(SITE, curatorId, null, [
      { ...key('bologa', BOLOGA_FORT), answer: 'accepted' },
    ], content(PICTURE, null));

    expect(outcome.result).toMatchObject({ accepted: 1, pictured: 0 });
    expect(await stored(records.bologa)).toMatchObject({ wikidata_item: BOLOGA_FORT, image_url: null, credit: null });
  });

  it('writes no picture that is not a Commons file, credited or not (ADR-0043)', async () => {
    const outcome = await answerComponentItemsUnderLock(SITE, curatorId, null, [
      { ...key('bologa', BOLOGA_FORT), answer: 'accepted' },
    ], content('https://example.org/fort.jpg', CREDIT));

    expect(outcome.result).toMatchObject({ accepted: 1, pictured: 0 });
    expect(await stored(records.bologa)).toMatchObject({ wikidata_item: BOLOGA_FORT, image_url: null, credit: null });
  });

  it('refuses, writing nothing, a candidate answered meanwhile and an item that became another component\'s', async () => {
    await answerComponentItemsUnderLock(SITE, curatorId, null, [{ ...key('bologa', BOLOGA_FORT), answer: 'accepted' }], content(null, null));
    const twice = await answerComponentItemsUnderLock(SITE, curatorId, null, [
      { ...key('bologa', BOLOGA_FORT), answer: 'accepted' },
    ], content(null, null));
    expect(twice.refusal).toMatchObject({ status: 409, error: expect.stringContaining('Bologa already has its item') });

    // The fort proposed for Buciumi too, after it became Bologa's: not open, so
    // the card never shows it, and an answer naming it is refused.
    await proposal(records.buciumi, BOLOGA_FORT, 'Castrul Bologa', 900, 0.3, false);
    expect((await card()).component_items.map((c: { recordId: number; item: string }) => [c.recordId, c.item]))
      .toEqual([[records.buciumi, BUCIUMI_FORT]]);
    const taken = await answerComponentItemsUnderLock(SITE, curatorId, null, [
      { ...key('buciumi', BOLOGA_FORT), answer: 'accepted' },
    ], content(null, null));
    expect(taken.refusal).toMatchObject({ status: 409, error: expect.stringContaining("already another component's item") });

    const twoForOne = await answerComponentItemsUnderLock(SITE, curatorId, null, [
      { ...key('buciumi', BUCIUMI_FORT), answer: 'accepted' }, { ...key('buciumi', BOLOGA_FORT), answer: 'accepted' },
    ], content(null, null));
    expect(twoForOne.refusal).toMatchObject({ status: 409 });
    expect(await stored(records.buciumi)).toMatchObject({ wikidata_item: null, claimed: false });
  });

  it("refuses a candidate of a component another place answers for, under this site's lock", async () => {
    // Another site's component with the same item proposed: named under this
    // site, it is no candidate of this site's, and nothing is written.
    const other = await pool.query<{ id: number }>(
      `INSERT INTO experiences (name, location)
       VALUES ('Another site', ST_SetSRID(ST_MakePoint(23.5, 47.5), 4326)) RETURNING id`,
    );
    const otherPart = await pool.query<{ id: number }>(
      `INSERT INTO experiences (name, location)
       VALUES ('Another fort', ST_SetSRID(ST_MakePoint(23.5, 47.5), 4326)) RETURNING id`,
    );
    const otherRecord = (await pool.query<{ id: number }>(
      `INSERT INTO source_records (experience_id, whole_id, source_id, external_id, curation_state, published_at)
       VALUES ($1, $2, 10, '9851-001', 'auto', NOW()) RETURNING id`, [otherPart.rows[0].id, other.rows[0].id],
    )).rows[0].id;
    try {
      await proposal(otherRecord, 'Q98510', 'Castrul Altul', 15, 1, true);
      const outcome = await answerComponentItemsUnderLock(SITE, curatorId, null, [
        { recordId: otherRecord, item: 'Q98510', answer: 'accepted' },
      ], content(null, null));
      expect(outcome.refusal).toMatchObject({ status: 409, error: expect.stringContaining("not one of this site's") });
      expect(await stored(otherRecord)).toMatchObject({ wikidata_item: null, claimed: false });
    } finally {
      await pool.query('DELETE FROM experiences WHERE id = ANY($1::int[])', [[other.rows[0].id, otherPart.rows[0].id]]);
    }
  });

  it('waits on another site confirming the same item, and then reads it as taken', async () => {
    // Another site's answer holds the fort's lock: this one must wait, not read
    // the item as free, and once the other has recorded the fort on its
    // component's record and committed, read it as taken. The item's lock is what the site's lock
    // cannot give, since the two sites' rows are different.
    const other = await pool.connect();
    try {
      await other.query('BEGIN');
      await other.query(`SELECT lock_place_identifiers('wikidata', ARRAY[$1::text])`, [BOLOGA_FORT]);
      let settled = false;
      const answer = answerComponentItemsUnderLock(SITE, curatorId, null, [
        { ...key('bologa', BOLOGA_FORT), answer: 'accepted' },
      ], content(null, null)).then(outcome => { settled = true; return outcome; });
      await new Promise(resolve => setTimeout(resolve, 300));
      expect(settled).toBe(false);
      await other.query('UPDATE source_records SET wikidata_items = ARRAY[$1] WHERE id = $2', [BOLOGA_FORT, records.buciumi]);
      await other.query('COMMIT');

      const outcome = await answer;
      expect(outcome.refusal).toMatchObject({ status: 409, error: expect.stringContaining("already another component's item") });
      expect(await stored(records.bologa)).toMatchObject({ wikidata_item: null, claimed: false });
    } finally {
      other.release();
    }
  });

  it('offers a batch the exact candidates to confirm and every open one to turn down', async () => {
    expect(await openCandidates(SITE, 'exact')).toEqual([key('bologa', BOLOGA_FORT)]);
    expect(await openCandidates(SITE, 'all')).toEqual([
      key('bologa', BOLOGA_FORT), key('bologa', BOLOGA_TOWER), key('buciumi', BUCIUMI_FORT),
    ]);
  });

  it('leaves to the card two exact candidates that compete for one component, and takes the rest (#1944)', async () => {
    await proposal(records.bologa, RIVAL_FORT, 'Castrul Bologa', 30, 1, true);
    await pool.query('UPDATE experience_component_item_proposals SET exact = true WHERE id = $1', [proposals.buciumi]);

    expect(await openCandidates(SITE, 'exact')).toEqual([key('buciumi', BUCIUMI_FORT)]);
  });

  it('leaves to the card an item offered exactly for two components (#1944)', async () => {
    await proposal(records.buciumi, BOLOGA_FORT, 'Castrul Bologa', 40, 1, true);

    expect(await openCandidates(SITE, 'exact')).toEqual([]);
    expect(await openCandidates(SITE, 'all')).toContainEqual(key('buciumi', BOLOGA_FORT));
  });

  it('takes an exact candidate whose only rival a curator took back, and leaves the one taken back (#1336, #1944)', async () => {
    const rival = await proposal(records.bologa, RIVAL_FORT, 'Castrul Bologa', 30, 1, true);
    await pool.query('UPDATE experience_component_item_proposals SET taken_back_at = NOW() WHERE id = $1', [rival]);

    expect(await openCandidates(SITE, 'exact')).toEqual([key('bologa', BOLOGA_FORT)]);
  });

  it('warns about an exact candidate Wikidata places in another site, and leaves it to the card (#1944)', async () => {
    await pool.query(
      `INSERT INTO experiences (id, name, location) VALUES ($1, 'Another site', ST_SetSRID(ST_MakePoint(36.3, 34.8), 4326))`, [OTHER_SITE],
    );
    await pool.query(
      `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at, wikidata_items)
       SELECT $1, s.kind_id, s.id, '9851', 'auto', NOW(), ARRAY[$2] FROM experience_sources s WHERE s.id = 1`,
      [OTHER_SITE, OTHER_SITE_ITEM],
    );
    // Bologa's fort names the other site as its whole; Buciumi's in a World Heritage designation's qualifier.
    await pool.query(
      `INSERT INTO workbench.wikidata_claims (subject, property, statement_id, rank, value_item, value, qualifiers)
       VALUES ($1, 'P361', $1 || '-P361', 0, $3, to_jsonb($3::text), NULL),
              ($2, 'P1435', $2 || '-P1435', 0, 'Q43113623', to_jsonb('Q43113623'::text), jsonb_build_object('P361', jsonb_build_array($3::text)))`,
      [BOLOGA_FORT, BUCIUMI_FORT, OTHER_SITE_ITEM],
    );
    try {
      const offered = (await card()).component_items as Array<{ item: string; otherSites: unknown[] }>;
      const another = [{ item: OTHER_SITE_ITEM, name: 'Another site' }];
      expect(offered.find(c => c.item === BOLOGA_FORT)?.otherSites).toEqual(another);
      expect(offered.find(c => c.item === BUCIUMI_FORT)?.otherSites).toEqual(another);
      expect(offered.find(c => c.item === BOLOGA_TOWER)?.otherSites).toEqual([]);
      expect(await openCandidates(SITE, 'exact')).toEqual([]);
      expect(await openCandidates(SITE, 'all')).toContainEqual(key('bologa', BOLOGA_FORT));
    } finally {
      await pool.query('DELETE FROM workbench.wikidata_claims WHERE subject = ANY($1::text[])', [[BOLOGA_FORT, BUCIUMI_FORT]]);
    }
  });

  it('does not warn on a designation that ended or a whole a better statement replaced (#1944)', async () => {
    await pool.query(
      `INSERT INTO experiences (id, name, location) VALUES ($1, 'Another site', ST_SetSRID(ST_MakePoint(36.3, 34.8), 4326))`, [OTHER_SITE],
    );
    await pool.query(
      `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at, wikidata_items)
       SELECT $1, s.kind_id, s.id, '9851', 'auto', NOW(), ARRAY[$2] FROM experience_sources s WHERE s.id = 1`,
      [OTHER_SITE, OTHER_SITE_ITEM],
    );
    // Bologa's fort was part of the other site until a renomination; Buciumi's names it at normal rank under a preferred whole.
    await pool.query(
      `INSERT INTO workbench.wikidata_claims (subject, property, statement_id, rank, value_item, value, qualifiers)
       VALUES ($1, 'P1435', $1 || '-P1435', 0, 'Q9259', to_jsonb('Q9259'::text),
               jsonb_build_object('P361', jsonb_build_array($3::text), 'P582', jsonb_build_array('2004-07-01'))),
              ($2, 'P361', $2 || '-P361-old', 0, $3, to_jsonb($3::text), NULL),
              ($2, 'P361', $2 || '-P361-new', 1, 'Q98518', to_jsonb('Q98518'::text), NULL)`,
      [BOLOGA_FORT, BUCIUMI_FORT, OTHER_SITE_ITEM],
    );
    try {
      const offered = (await card()).component_items as Array<{ item: string; otherSites: unknown[] }>;
      expect(offered.find(c => c.item === BOLOGA_FORT)?.otherSites).toEqual([]);
      expect(offered.find(c => c.item === BUCIUMI_FORT)?.otherSites).toEqual([]);
    } finally {
      await pool.query('DELETE FROM workbench.wikidata_claims WHERE subject = ANY($1::text[])', [[BOLOGA_FORT, BUCIUMI_FORT]]);
    }
  });

  it("does not warn where the whole Wikidata names is the site's own item, under any number (#1944)", async () => {
    // The Jesuit Missions' parts carry 291 under the site's item, which states 275.
    await pool.query('UPDATE source_records SET wikidata_items = ARRAY[$1] WHERE id = $2', [OTHER_SITE_ITEM, membershipId]);
    await pool.query(
      `INSERT INTO workbench.wikidata_claims (subject, property, statement_id, rank, value_item, value)
       VALUES ($1, 'P361', $1 || '-P361', 0, $2, to_jsonb($2::text))`, [BOLOGA_FORT, OTHER_SITE_ITEM],
    );
    try {
      const offered = (await card()).component_items as Array<{ item: string; otherSites: unknown[] }>;
      expect(offered.find(c => c.item === BOLOGA_FORT)?.otherSites).toEqual([]);
      expect(await openCandidates(SITE, 'exact')).toEqual([key('bologa', BOLOGA_FORT)]);
    } finally {
      await pool.query('DELETE FROM workbench.wikidata_claims WHERE subject = $1', [BOLOGA_FORT]);
    }
  });

  const LAURIUM = [{ item: 'Q18813285', label: 'Laurium' }];
  /** The pass found Laurium carrying the fort's component's reference, as it stood then. */
  const carriedFor = (reference: string) => pool.query(
    `UPDATE experience_component_item_proposals
        SET reference_carriers = $2::jsonb,
            evidence = jsonb_build_object('references', '[]'::jsonb, 'carriesReference', false, 'carriersFor', $3::text)
      WHERE id = $1`,
    [proposals.fort, JSON.stringify(LAURIUM), reference],
  );

  it("warns about an exact candidate whose component's reference another item carries too, and leaves it to the card (#1944)", async () => {
    await carriedFor('9850-001');

    const offered = (await card()).component_items as Array<{ item: string; referenceCarriers: unknown[] }>;
    expect(offered.find(c => c.item === BOLOGA_FORT)?.referenceCarriers).toEqual(LAURIUM);
    expect(offered.find(c => c.item === BUCIUMI_FORT)?.referenceCarriers).toEqual([]);
    expect(await openCandidates(SITE, 'exact')).toEqual([]);
    expect(await openCandidates(SITE, 'all')).toContainEqual(key('bologa', BOLOGA_FORT));
  });

  it('neither warns nor holds back a candidate whose carriers were read for a number the list has since changed, or for none (#3125)', async () => {
    // The pass read Laurium as a carrier of 9850-001; the list then renumbered Bologa's component.
    await carriedFor('9850-001');
    await pool.query("UPDATE source_records SET external_id = '9850rev-001' WHERE id = $1", [records.bologa]);

    let offered = (await card()).component_items as Array<{ item: string; referenceCarriers: unknown[] }>;
    expect(offered.find(c => c.item === BOLOGA_FORT)?.referenceCarriers).toEqual([]);
    expect(await openCandidates(SITE, 'exact')).toContainEqual(key('bologa', BOLOGA_FORT));

    // A proposal kept before a pass recorded which number its carriers are for.
    await pool.query("UPDATE source_records SET external_id = '9850-001' WHERE id = $1", [records.bologa]);
    await pool.query("UPDATE experience_component_item_proposals SET evidence = evidence - 'carriersFor' WHERE id = $1", [proposals.fort]);
    offered = (await card()).component_items as Array<{ item: string; referenceCarriers: unknown[] }>;
    expect(offered.find(c => c.item === BOLOGA_FORT)?.referenceCarriers).toEqual([]);
    expect(await openCandidates(SITE, 'exact')).toContainEqual(key('bologa', BOLOGA_FORT));
  });

  it('leaves to the card an exact candidate whose item holds another part of the site (#1944)', async () => {
    // The resolved component's item names the fort its whole: the fort may name more than Bologa.
    await pool.query(
      `INSERT INTO workbench.wikidata_claims (subject, property, statement_id, rank, value_item, value)
       VALUES ($1, 'P361', $1 || '-P361-' || $2, 0, $2, to_jsonb($2::text))`, [RESOLVED, BOLOGA_FORT],
    );
    try {
      expect(await openCandidates(SITE, 'exact')).toEqual([]);
      expect(await openCandidates(SITE, 'all')).toContainEqual(key('bologa', BOLOGA_FORT));
    } finally {
      await pool.query('DELETE FROM workbench.wikidata_claims WHERE subject = $1', [RESOLVED]);
    }
  });

  it("keeps in the batch an exact candidate for the site's own line, whose item holds the site's parts by right (#1944)", async () => {
    // A site that became serial still holds the record of its own line until it leaves.
    const ownLine = (await pool.query<{ id: number }>(
      `INSERT INTO source_records (experience_id, whole_id, source_id, external_id, curation_state, published_at)
       VALUES ($1, $1, 10, '9850', 'auto', NOW()) RETURNING id`, [SITE],
    )).rows[0].id;
    const siteItem = 'Q98510';
    await proposal(ownLine, siteItem, 'Frontiers of Dacia', 0, 1, true);
    await pool.query(
      `INSERT INTO workbench.wikidata_claims (subject, property, statement_id, rank, value_item, value)
       VALUES ($1, 'P527', $1 || '-P527-' || $2, 0, $2, to_jsonb($2::text))`, [siteItem, RESOLVED],
    );
    try {
      expect(await openCandidates(SITE, 'exact')).toContainEqual({ recordId: ownLine, item: siteItem });
      const offered = (await card()).component_items as Array<{ recordId: number; holds: unknown[] }>;
      expect(offered.find(candidate => candidate.recordId === ownLine)?.holds).toEqual([]);
    } finally {
      await pool.query('DELETE FROM workbench.wikidata_claims WHERE subject = $1', [siteItem]);
    }
  });

  it("leaves a component whose item a curator chose alone when the run's index knows nothing of it", async () => {
    await answerComponentItemsUnderLock(SITE, curatorId, null, [{ ...key('bologa', BOLOGA_FORT), answer: 'accepted' }],
      content(PICTURE, CREDIT));
    // The run resolves Bologa's reference to no item and offers it nothing.
    const changed = await writeComponentContents(SITE, [
      { ref: '9850-001', imageUrl: null, imageCredit: null, subtitle: null, articleUrl: null, websiteUrl: null },
    ], { syncLogId: null, sourceId: 1 });

    expect(changed).toEqual([]);
    expect(await stored(records.bologa)).toMatchObject({ image_url: PICTURE, description: 'Roman fort in Cluj County, Romania' });
  });
});
