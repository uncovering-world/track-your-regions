import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { inTransaction, pool } from './index.js';
import type { RecordPeriods, SourcedDate } from './placePeriodsWriter.js';
import { lockExperience } from './experienceWriter.js';
import { writeHeldLineFields } from './partFieldsWriter.js';
import { insertChange } from '../testSupport/changes.js';
import { writeComponentLines, type ComponentLine } from '../services/sync/componentLineWriter.js';
import { writeComponentContents } from '../services/sync/componentContentWriter.js';
import { upsertExperienceRecord, type ExperienceUpsertParams } from '../services/sync/experienceUpsert.js';
import { creditOnFilePage } from '../services/sync/imageCredit.js';
import { clearUnshowablePicture, writeFoundPicture } from '../services/sync/pictureRepair.js';
import { acceptSourceUnderLock } from '../controllers/experience/acceptSourceController.js';
import { answerAdmissionUnderLock } from '../controllers/experience/lifecycleController.js';
import { publishUnderLock } from '../controllers/experience/publishController.js';
import { chooseViewsUnderLock } from '../controllers/experience/viewChoiceController.js';
import { mergePlaces, undoMerge } from '../controllers/experience/placeMerge.js';

/**
 * What of each source's view of a place is accepted (ADR-0287), executed
 * against PostgreSQL through the writers that decide it: a source's run, a
 * curator's publication, acceptance and choice, a picture repair and a merge.
 *
 * Six places, each as its sources know it. Marble Arch in London is a
 * monument, whose source renamed it "Marble Arch (London)". Cologne Cathedral
 * is a place of worship by its item and a World Heritage site by its number,
 * two sources that can disagree. Shanti Stupa in Pokhara is a place of worship
 * and a tower by one item. Sky Tower in Auckland is a tower that arrives. The
 * Civic Tower of Pavia fell in 1989, so a kind takes it in unread. Ancient
 * Thebes is a serial site, whose list names Karnak and Luxor. Ids and items are
 * the fixture's own, deleted before and after.
 */

const MARBLE_ARCH = 93410;
const COLOGNE = 93420;
const SHANTI = 93430;
const PAVIA = 93440;
const THEBES = 93450;
const PLACES = [MARBLE_ARCH, COLOGNE, SHANTI, PAVIA, THEBES];
const ITEM: Record<number, string> = { [MARBLE_ARCH]: 'Q93410001', [COLOGNE]: 'Q93420001', [SHANTI]: 'Q93430001', [PAVIA]: 'Q93440002' };
const SKY_TOWER_ITEM = 'Q93440001';
const COLOGNE_SITE = '93420';
/** The GADM leaves a short move stays within: Westminster and Cologne's Altstadt-Nord stand in as boxes. */
const LEAVES: Array<[id: number, name: string, west: number, south: number]> = [
  [93410001, 'Westminster', -0.2, 51.48], [93420001, 'Altstadt-Nord', 6.93, 50.92],
];
const CURATOR_UUID = '00000000-0000-4000-8000-000000093410';
const file = (name: string) => `https://commons.wikimedia.org/wiki/Special:FilePath/${name}.jpg`;
const article = (title: string) => `https://en.wikipedia.org/wiki/${title}`;
const creditOf = (author: string, license = 'CC BY-SA 4.0') => ({ author, license });

const START: Record<number, { name: string; subtitle: string; lon: number; lat: number }> = {
  [MARBLE_ARCH]: { name: 'Marble Arch', subtitle: 'Triumphal arch in London', lon: -0.15888, lat: 51.51306 },
  [COLOGNE]: { name: 'Cologne Cathedral', subtitle: 'Gothic cathedral in Cologne', lon: 6.9583, lat: 50.9413 },
  [SHANTI]: { name: 'Shanti Stupa', subtitle: 'Buddhist pagoda above Pokhara', lon: 83.9452, lat: 28.2011 },
  [PAVIA]: { name: 'Civic Tower of Pavia', subtitle: 'Bell tower that stood in Pavia', lon: 9.1531, lat: 45.1848 },
  [THEBES]: { name: 'Ancient Thebes', subtitle: 'Temples and tombs at Luxor', lon: 32.65, lat: 25.71 },
};

interface Accepted {
  name: string | null; subtitle: string | null; image: string | null; credit: unknown; article: string | null; lon: number | null;
}

const NOTHING: Accepted = { name: null, subtitle: null, image: null, credit: null, article: null, lon: null };

let sources: Record<string, number> = {};
let curatorId = 0;
const logs: number[] = [];

/** The record of `source` for a place, with what it reports, or accepted, of it. */
async function record(source: string, externalId: string): Promise<{ id: number; accepted: Accepted; reported: Accepted; state: string }> {
  const readings = (prefix: string) => `jsonb_build_object('name', ${prefix}_name, 'subtitle', ${prefix}_subtitle, 'image', ${prefix}_image_url,
    'credit', ${prefix}_image_credit, 'article', ${prefix}_wikipedia_url, 'lon', ST_X(${prefix}_location))`;
  return (await pool.query(
    `SELECT id, curation_state AS state, ${readings('accepted')} AS accepted, ${readings('reported')} AS reported
       FROM source_records WHERE source_id = $1 AND external_id = $2 AND kind_id IS NOT NULL`,
    [sources[source], externalId],
  )).rows[0];
}

const accepted = async (source: string, externalId: string) => (await record(source, externalId)).accepted;

/** One run of `source` over the place, its log and its change record written as a run writes them. */
async function run(
  source: string, placeId: number, overrides: Partial<ExperienceUpsertParams> = {}, externalId = ITEM[placeId], lifetime?: RecordPeriods,
) {
  const log = (await pool.query<{ id: number }>(
    `INSERT INTO experience_sync_logs (source_id, status, completed_at) VALUES ($1, 'success', NOW()) RETURNING id`, [sources[source]],
  )).rows[0].id;
  logs.push(log);
  const { metadata, ...fields } = overrides;
  const outcome = await upsertExperienceRecord({
    sourceId: sources[source], externalId, nameLocal: {}, description: null, type: null, tags: [], ...START[placeId],
    imageUrl: file(`${placeId}-first`),
    metadata: { imageCredit: creditOf('First photographer'), wikipediaUrl: article(`${placeId}_first`), ...metadata },
    ...fields,
  }, { syncLogId: log, ...(lifetime ? { lifetimes: new Map([[externalId, { place: lifetime }]]) } : {}) });
  const { changedFields, heldFields, curatedConflicts } = outcome.changeSet;
  await insertChange(pool, {
    syncLogId: log, experienceId: outcome.experienceId, externalId,
    fields: [
      ...changedFields, ...heldFields.map(change => ({ ...change, held: true })),
      ...curatedConflicts.map(change => ({ ...change, curatedConflict: true })),
    ],
  });
  return { log, held: heldFields.map(change => change.field), placeId: outcome.experienceId };
}

/** A place readers see, known to `source` by its item, holding nothing any run brought yet. */
async function place(placeId: number, holders: Array<[source: string, externalId: string, state: 'auto' | 'pending']>): Promise<void> {
  const { name, lon, lat } = START[placeId];
  await pool.query(
    `INSERT INTO experiences (id, name, location) VALUES ($1, $2, ST_SetSRID(ST_MakePoint($3, $4), 4326))`, [placeId, name, lon, lat],
  );
  for (const [source, externalId, state] of holders) {
    await pool.query(
      `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at)
       SELECT $1, s.kind_id, s.id, $3, $4::text, CASE WHEN $4::text = 'auto' THEN NOW() END FROM experience_sources s WHERE s.id = $2`,
      [placeId, sources[source], externalId, state],
    );
  }
}

/** A place one gated source brought and a curator published: everything of its first reading is accepted. */
async function published(source: string, placeId: number): Promise<void> {
  await place(placeId, [[source, ITEM[placeId], 'pending']]);
  await run(source, placeId);
  const { refusal } = await publishUnderLock(placeId, curatorId, null, {});
  expect(refusal).toBeUndefined();
}

const firstOf = (placeId: number): Accepted => ({
  name: START[placeId].name, subtitle: START[placeId].subtitle, image: file(`${placeId}-first`),
  credit: creditOf('First photographer'), article: article(`${placeId}_first`), lon: START[placeId].lon,
});

async function clear(): Promise<void> {
  const items = [...Object.values(ITEM), SKY_TOWER_ITEM, COLOGNE_SITE];
  const ids = (await pool.query<{ id: number }>(
    `SELECT id FROM experiences WHERE id = ANY($1::int[])
      UNION SELECT experience_id FROM source_records WHERE external_id = ANY($2::text[])`, [PLACES, items],
  )).rows.map(row => row.id);
  await pool.query('DELETE FROM experience_merges WHERE survivor_id = ANY($1) OR folded_id = ANY($1)', [ids]);
  await pool.query('UPDATE experiences SET merged_into_id = NULL WHERE id = ANY($1)', [ids]);
  await pool.query('DELETE FROM experience_curation_log WHERE experience_id = ANY($1)', [ids]);
  await pool.query('DELETE FROM experiences WHERE id IN (SELECT part_id FROM experience_parts WHERE whole_id = ANY($1))', [ids]);
  await pool.query('DELETE FROM experiences WHERE id = ANY($1)', [ids]);
  await pool.query('DELETE FROM experience_sync_logs WHERE id = ANY($1::int[])', [logs.splice(0)]);
  await pool.query('DELETE FROM users WHERE uuid = $1', [CURATOR_UUID]);
  await pool.query('DELETE FROM administrative_divisions WHERE id = ANY($1::int[])', [LEAVES.map(([id]) => id)]);
}

beforeEach(async () => {
  await clear();
  sources = Object.fromEntries((await pool.query<{ id: number; name: string }>('SELECT id, name FROM experience_sources')).rows
    .map(row => [row.name, row.id]));
  curatorId = (await pool.query<{ id: number }>(
    `INSERT INTO users (uuid, display_name, role) VALUES ($1, 'A curator', 'curator') RETURNING id`, [CURATOR_UUID],
  )).rows[0].id;
  for (const [id, name, west, south] of LEAVES) {
    await pool.query(
      `INSERT INTO administrative_divisions (id, name, geom)
       VALUES ($1, $2, ST_Multi(ST_MakeEnvelope($3, $4, $5, $6, 4326)))`, [id, name, west, south, west + 0.06, south + 0.06],
    );
  }
});

afterAll(async () => {
  await clear();
  await pool.end();
});

const WORSHIP = 'Places of worship';
const MONUMENTS = 'Monuments & memorials';
const HERITAGE = 'UNESCO World Heritage Sites';
const TOWERS = 'Towers';
const ARCHAEOLOGY = 'Archaeology';
const RENAMED = { name: 'Marble Arch (London)' };

describe("a source's reading is accepted (ADR-0287)", () => {
  describe('by a run', () => {
    it('whole, where the gate does not hold the run: a World Heritage run over a site readers see', async () => {
      await place(COLOGNE, [[HERITAGE, COLOGNE_SITE, 'auto']]);
      await run(HERITAGE, COLOGNE, {}, COLOGNE_SITE);
      expect(await accepted(HERITAGE, COLOGNE_SITE)).toEqual(firstOf(COLOGNE));

      await run(HERITAGE, COLOGNE, { name: 'Kölner Dom', lon: 6.9683, imageUrl: null }, COLOGNE_SITE);
      const { accepted: now, reported } = await record(HERITAGE, COLOGNE_SITE);
      expect(now).toEqual(reported);
      expect(now).toMatchObject({ name: 'Kölner Dom', lon: 6.9683, image: null, credit: null });
    });

    it('not where the gate holds it: the arch keeps the readings before the change', async () => {
      await published(MONUMENTS, MARBLE_ARCH);
      const { held } = await run(MONUMENTS, MARBLE_ARCH, {
        ...RENAMED, subtitle: 'Gate that was never a gate', lon: -0.1688, imageUrl: file('second'),
        metadata: { imageCredit: creditOf('Second photographer'), wikipediaUrl: article('Second') },
      });

      expect(held.sort()).toEqual(['imageUrl', 'location', 'metadata.imageCredit', 'metadata.wikipediaUrl', 'name', 'subtitle']);
      const { accepted: kept, reported } = await record(MONUMENTS, ITEM[MARBLE_ARCH]);
      expect(kept).toEqual(firstOf(MARBLE_ARCH));
      expect(reported).toMatchObject({ ...RENAMED, image: file('second'), article: article('Second') });
    });

    it('for the fields that pass the gate, beside one that waits: typesetting, a short move, a first subtitle, the same file\'s credit', async () => {
      await place(MARBLE_ARCH, [[MONUMENTS, ITEM[MARBLE_ARCH], 'pending']]);
      await run(MONUMENTS, MARBLE_ARCH, { name: "Queen's Arch", subtitle: null });
      await publishUnderLock(MARBLE_ARCH, curatorId, null, {});
      expect(await accepted(MONUMENTS, ITEM[MARBLE_ARCH])).toMatchObject({ name: "Queen's Arch", subtitle: null });

      const { held } = await run(MONUMENTS, MARBLE_ARCH, {
        name: 'Queen’s Arch', lon: -0.1595,
        metadata: { imageCredit: creditOf('First photographer, London'), wikipediaUrl: article('Second') },
      });

      expect(held).toEqual(['metadata.wikipediaUrl']);
      expect(await accepted(MONUMENTS, ITEM[MARBLE_ARCH])).toEqual({
        ...firstOf(MARBLE_ARCH), name: 'Queen’s Arch', lon: -0.1595, credit: creditOf('First photographer, London'),
      });
    });

    it("not where a curator's claim refuses it, though it would pass the gate: a quote curled, a coordinate 140 m from the curator's", async () => {
      await place(MARBLE_ARCH, [[MONUMENTS, ITEM[MARBLE_ARCH], 'pending']]);
      await run(MONUMENTS, MARBLE_ARCH, { name: "Queen's Arch" });
      await publishUnderLock(MARBLE_ARCH, curatorId, null, {});
      await pool.query(
        `UPDATE experiences SET name = 'The Marble Arch', location = ST_SetSRID(ST_MakePoint(-0.1575, 51.51306), 4326), curated_fields = '{name,location}'
          WHERE id = $1`, [MARBLE_ARCH],
      );
      const { held } = await run(MONUMENTS, MARBLE_ARCH, { name: 'Queen’s Arch', lon: -0.1595 });
      expect(held).toEqual([]);
      expect(await accepted(MONUMENTS, ITEM[MARBLE_ARCH])).toEqual({ ...firstOf(MARBLE_ARCH), name: "Queen's Arch" });
    });

    it('not a credit that waits beside the picture already accepted', async () => {
      await published(MONUMENTS, MARBLE_ARCH);
      const { held } = await run(MONUMENTS, MARBLE_ARCH, { metadata: { imageCredit: creditOf('First photographer', 'CC BY-NC 2.0') } });
      expect(held).toEqual(['metadata.imageCredit']);
      expect(await accepted(MONUMENTS, ITEM[MARBLE_ARCH])).toEqual(firstOf(MARBLE_ARCH));
    });
  });

  describe('where another source contradicts it, under the gate', () => {
    /** Cologne Cathedral as both sources first reported it, in agreement, and as readers see it. */
    async function cologne(): Promise<void> {
      await place(COLOGNE, [[HERITAGE, COLOGNE_SITE, 'auto'], [WORSHIP, ITEM[COLOGNE], 'pending']]);
      await run(HERITAGE, COLOGNE, {}, COLOGNE_SITE);
      await run(WORSHIP, COLOGNE);
      const { refusal } = await publishUnderLock(COLOGNE, curatorId, null, { membershipId: (await record(WORSHIP, ITEM[COLOGNE])).id });
      expect(refusal).toBeUndefined();
      expect(await accepted(WORSHIP, ITEM[COLOGNE])).toEqual(firstOf(COLOGNE));
    }

    it('by the run that brings it where the list comes first, and not where the source does: the cathedral renamed "Kölner Dom" and moved', async () => {
      await cologne();
      const { held } = await run(WORSHIP, COLOGNE, {
        name: 'Kölner Dom', subtitle: 'Roman Catholic cathedral', lon: 6.9683, metadata: { wikipediaUrl: article('Second') },
      });

      expect(held).toEqual(['location']);
      expect(await accepted(WORSHIP, ITEM[COLOGNE])).toEqual({
        ...firstOf(COLOGNE), name: 'Kölner Dom', subtitle: 'Roman Catholic cathedral', article: article('Second'),
      });
      // The World Heritage list's own reading is its own.
      expect(await accepted(HERITAGE, COLOGNE_SITE)).toEqual(firstOf(COLOGNE));
    });

    it('where its rewrite of the value shown passes the gate by itself', async () => {
      await place(COLOGNE, [[HERITAGE, COLOGNE_SITE, 'auto'], [WORSHIP, ITEM[COLOGNE], 'pending']]);
      await run(HERITAGE, COLOGNE, {}, COLOGNE_SITE);
      await run(WORSHIP, COLOGNE, { name: "Cologne's Dom", subtitle: 'Church', lon: 6.9683 });
      await publishUnderLock(COLOGNE, curatorId, null, { membershipId: (await record(WORSHIP, ITEM[COLOGNE])).id });
      expect(await accepted(WORSHIP, ITEM[COLOGNE])).toMatchObject({ name: "Cologne's Dom", subtitle: 'Church', lon: 6.9683 });

      // A move of 40 m from where the place stands, and texts the list's come before.
      const { held } = await run(WORSHIP, COLOGNE, { name: 'Cologne’s Dom', lon: 6.9689 });
      expect(held).toEqual([]);
      expect(await accepted(WORSHIP, ITEM[COLOGNE])).toEqual({ ...firstOf(COLOGNE), name: 'Cologne’s Dom', lon: 6.9689 });

      // Farther, it waits.
      expect((await run(WORSHIP, COLOGNE, { name: 'Cologne’s Dom', lon: 6.959 })).held).toEqual(['location']);
      expect(await accepted(WORSHIP, ITEM[COLOGNE])).toEqual({ ...firstOf(COLOGNE), name: 'Cologne’s Dom', lon: 6.9689 });
    });

    it('not where a curator refused that very value, though its rewrite would pass the gate', async () => {
      await place(COLOGNE, [[HERITAGE, COLOGNE_SITE, 'auto'], [WORSHIP, ITEM[COLOGNE], 'pending']]);
      await run(HERITAGE, COLOGNE, {}, COLOGNE_SITE);
      await run(WORSHIP, COLOGNE, { name: "Cologne's Dom", lon: 6.9683 });
      await publishUnderLock(COLOGNE, curatorId, null, { membershipId: (await record(WORSHIP, ITEM[COLOGNE])).id });
      const refuse = (field: string, value: unknown) => pool.query(
        `INSERT INTO experience_held_decisions (experience_id, field, answer, value) VALUES ($1, $2, 'refused', $3::jsonb)`,
        [COLOGNE, field, JSON.stringify(value)],
      );
      await refuse('name', 'Cologne’s Dom');
      await refuse('location', { lon: 6.9689, lat: START[COLOGNE].lat });

      const { held } = await run(WORSHIP, COLOGNE, { name: 'Cologne’s Dom', lon: 6.9689 });
      expect(held).toEqual(['location']);
      expect(await accepted(WORSHIP, ITEM[COLOGNE])).toEqual({ ...firstOf(COLOGNE), name: "Cologne's Dom", lon: 6.9683 });
    });

    it('with the credit Commons gave for a chosen picture whose source named none', async () => {
      await cologne();
      await run(WORSHIP, COLOGNE, { imageUrl: file('second'), metadata: { imageCredit: undefined } });
      const { id } = await record(WORSHIP, ITEM[COLOGNE]);
      const { refusal } = await chooseViewsUnderLock(
        COLOGNE, curatorId, null, [{ field: 'imageUrl', membershipId: id }], [sources[HERITAGE], sources[WORSHIP]],
        { url: file('second'), credit: { author: 'Second photographer', license: 'CC0', licenseUrl: null, detailsUrl: null, attributionRequired: false } },
      );
      expect(refusal).toBeUndefined();
      expect(await accepted(WORSHIP, ITEM[COLOGNE])).toMatchObject({ image: file('second'), credit: { author: 'Second photographer' } });
    });

    it('by the curator who chooses the source, that field alone', async () => {
      await cologne();
      await run(WORSHIP, COLOGNE, { name: 'Kölner Dom', lon: 6.9683 });
      const { result, refusal } = await chooseViewsUnderLock(
        COLOGNE, curatorId, null, [{ field: 'name', membershipId: (await record(WORSHIP, ITEM[COLOGNE])).id }],
        [sources[HERITAGE], sources[WORSHIP]],
      );
      expect(refusal).toBeUndefined();
      expect(result?.changed).toEqual(['name']);
      expect(await accepted(WORSHIP, ITEM[COLOGNE])).toEqual({ ...firstOf(COLOGNE), name: 'Kölner Dom' });
    });
  });

  describe('by a curator', () => {
    it('who publishes one held field and leaves another', async () => {
      await published(MONUMENTS, MARBLE_ARCH);
      const { log } = await run(MONUMENTS, MARBLE_ARCH, { ...RENAMED, metadata: { wikipediaUrl: article('Second') } });

      const { result } = await publishUnderLock(MARBLE_ARCH, curatorId, null, { heldFields: ['name'], expectedSyncLogId: log });

      expect(result?.appliedFields).toEqual(['name']);
      expect(await accepted(MONUMENTS, ITEM[MARBLE_ARCH])).toEqual({ ...firstOf(MARBLE_ARCH), ...RENAMED });
    });

    it("who publishes a held picture, with the photographer's credit", async () => {
      await published(MONUMENTS, MARBLE_ARCH);
      const { log } = await run(MONUMENTS, MARBLE_ARCH, { imageUrl: file('second'), metadata: { imageCredit: creditOf('Second photographer') } });
      await publishUnderLock(MARBLE_ARCH, curatorId, null, { expectedSyncLogId: log });
      expect(await accepted(MONUMENTS, ITEM[MARBLE_ARCH])).toEqual({
        ...firstOf(MARBLE_ARCH), image: file('second'), credit: creditOf('Second photographer'),
      });
    });

    it("who gives a corrected name back to the source; the run's value was not accepted while the correction stood", async () => {
      await published(MONUMENTS, MARBLE_ARCH);
      await pool.query(`UPDATE experiences SET name = 'The Marble Arch', curated_fields = '{name}' WHERE id = $1`, [MARBLE_ARCH]);
      const { log } = await run(MONUMENTS, MARBLE_ARCH, RENAMED);
      expect(await accepted(MONUMENTS, ITEM[MARBLE_ARCH])).toEqual(firstOf(MARBLE_ARCH));

      const { refusal } = await acceptSourceUnderLock(MARBLE_ARCH, curatorId, null, ['name'], log);
      expect(refusal).toBeUndefined();
      expect(await accepted(MONUMENTS, ITEM[MARBLE_ARCH])).toEqual({ ...firstOf(MARBLE_ARCH), ...RENAMED });
    });

    it('who publishes an arrival: a second kind of a place readers see, whose readings changed nothing shown', async () => {
      await place(COLOGNE, [[HERITAGE, COLOGNE_SITE, 'auto'], [WORSHIP, ITEM[COLOGNE], 'pending']]);
      await run(HERITAGE, COLOGNE, {}, COLOGNE_SITE);
      await run(WORSHIP, COLOGNE, { name: 'Kölner Dom', lon: 6.9683 });
      expect(await accepted(WORSHIP, ITEM[COLOGNE])).toMatchObject({ name: 'Kölner Dom', lon: 6.9683 });

      const { id } = await record(WORSHIP, ITEM[COLOGNE]);
      const { refusal } = await publishUnderLock(COLOGNE, curatorId, null, { membershipId: id });
      expect(refusal).toBeUndefined();
      expect(await accepted(WORSHIP, ITEM[COLOGNE])).toEqual({ ...firstOf(COLOGNE), name: 'Kölner Dom', lon: 6.9683 });
    });

    it('who puts back an arrival the rule refused, which publishes it', async () => {
      await place(COLOGNE, [[HERITAGE, COLOGNE_SITE, 'auto'], [WORSHIP, ITEM[COLOGNE], 'pending']]);
      await run(HERITAGE, COLOGNE, {}, COLOGNE_SITE);
      await run(WORSHIP, COLOGNE, { name: 'Kölner Dom' });
      const { id } = await record(WORSHIP, ITEM[COLOGNE]);
      await pool.query(`UPDATE source_records SET admission = 'refused', admission_code = 'curator' WHERE id = $1`, [id]);

      const { refusal } = await answerAdmissionUnderLock(COLOGNE, curatorId, null, { decision: 'override', membershipId: id });
      expect(refusal).toBeUndefined();
      expect(await record(WORSHIP, ITEM[COLOGNE])).toMatchObject({ state: 'verified', accepted: { name: 'Kölner Dom' } });
    });

    it('of a new place, which nobody sees until then: Sky Tower as its run left it', async () => {
      const { placeId } = await run(TOWERS, MARBLE_ARCH, { name: 'Sky Tower', lon: 174.7622, lat: -36.8485 }, SKY_TOWER_ITEM);
      await run(TOWERS, MARBLE_ARCH, { name: 'Sky Tower (Auckland)', lon: 174.7622, lat: -36.8485 }, SKY_TOWER_ITEM);
      await publishUnderLock(placeId, curatorId, null, {});
      expect(await accepted(TOWERS, SKY_TOWER_ITEM)).toMatchObject({ name: 'Sky Tower (Auckland)', lon: 174.7622 });
    });
  });

  describe('for every record that reads one Wikidata item', () => {
    /** The stupa in both kinds, published in the first and arriving in the second. */
    async function shanti(): Promise<void> {
      await published(WORSHIP, SHANTI);
      await pool.query(
        `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state)
         SELECT $1, s.kind_id, s.id, $3, 'pending' FROM experience_sources s WHERE s.id = $2`,
        [SHANTI, sources[TOWERS], ITEM[SHANTI]],
      );
    }

    it('once a curator accepts it on the card of one', async () => {
      await shanti();
      await run(TOWERS, SHANTI);
      await publishUnderLock(SHANTI, curatorId, null, { membershipId: (await record(TOWERS, ITEM[SHANTI])).id });
      const second = { metadata: { wikipediaUrl: article('Second') } };
      const { log } = await run(WORSHIP, SHANTI, second);
      await run(TOWERS, SHANTI, second);
      expect(await accepted(TOWERS, ITEM[SHANTI])).toEqual(firstOf(SHANTI));

      await publishUnderLock(SHANTI, curatorId, null, {
        membershipId: (await record(WORSHIP, ITEM[SHANTI])).id, heldFields: ['metadata.wikipediaUrl'], expectedSyncLogId: log,
      });
      expect(await accepted(WORSHIP, ITEM[SHANTI])).toEqual({ ...firstOf(SHANTI), article: article('Second') });
      expect(await accepted(TOWERS, ITEM[SHANTI])).toEqual({ ...firstOf(SHANTI), article: article('Second') });
    });

    it('nor does a second kind that takes the place in unread, gone at a dated end: the tower that fell in 1989', async () => {
      const on = (year: number, property: string): SourcedDate => ({ year, month: null, day: null, span: null, circa: false, property, statement: null });
      const fell: RecordPeriods = { stood: [{ from: on(1060, 'P571'), ended: true, until: on(1989, 'P576'), ending: null, what: null }], used: [] };
      await place(PAVIA, [[MONUMENTS, ITEM[PAVIA], 'pending']]);
      await run(MONUMENTS, PAVIA, {}, ITEM[PAVIA], fell);
      await publishUnderLock(PAVIA, curatorId, null, {});
      const renamed = { name: 'Torre Civica' };
      expect((await run(MONUMENTS, PAVIA, renamed, ITEM[PAVIA], fell)).held).toEqual(['name']);

      expect((await run(TOWERS, PAVIA, renamed, ITEM[PAVIA], fell)).placeId).toBe(PAVIA);
      expect(await record(TOWERS, ITEM[PAVIA])).toMatchObject({ state: 'auto', accepted: firstOf(PAVIA), reported: renamed });
    });

    it('but publishing it in a second kind answers no question the first one asks', async () => {
      await shanti();
      const renamed = { name: 'World Peace Pagoda' };
      expect((await run(WORSHIP, SHANTI, renamed)).held).toEqual(['name']);
      await run(TOWERS, SHANTI, renamed);

      await publishUnderLock(SHANTI, curatorId, null, { membershipId: (await record(TOWERS, ITEM[SHANTI])).id });
      expect(await accepted(TOWERS, ITEM[SHANTI])).toEqual(firstOf(SHANTI));
      expect(await accepted(WORSHIP, ITEM[SHANTI])).toEqual(firstOf(SHANTI));
    });
  });

  it('by a picture repair, for the item the picture was read from; a picture taken away is accepted of nobody', async () => {
    await place(COLOGNE, [[HERITAGE, COLOGNE_SITE, 'auto'], [WORSHIP, ITEM[COLOGNE], 'auto']]);
    expect(await writeFoundPicture({ id: COLOGNE, external_id: ITEM[COLOGNE] }, file('repair'), {
      author: 'Repairer', license: 'CC0', licenseUrl: null, detailsUrl: null, attributionRequired: false,
    })).toBe('written');
    expect(await accepted(WORSHIP, ITEM[COLOGNE])).toMatchObject({ image: file('repair'), credit: { author: 'Repairer' } });
    expect(await accepted(HERITAGE, COLOGNE_SITE)).toEqual(NOTHING);

    expect(await clearUnshowablePicture(COLOGNE)).toBe(true);
    expect(await accepted(WORSHIP, ITEM[COLOGNE])).toEqual(NOTHING);

    await pool.query(`UPDATE experiences SET curated_fields = '{image_url}' WHERE id = $1`, [COLOGNE]);
    expect(await writeFoundPicture({ id: COLOGNE, external_id: ITEM[COLOGNE] }, file('repair'), creditOnFilePage(file('repair')))).toBe('kept');
    expect(await accepted(WORSHIP, ITEM[COLOGNE])).toEqual(NOTHING);
  });

  it('by a picture repair, but never the photo a curator declined; another from its item is written (#3428)', async () => {
    await place(COLOGNE, [[HERITAGE, COLOGNE_SITE, 'auto'], [WORSHIP, ITEM[COLOGNE], 'auto']]);
    await pool.query(
      `UPDATE experiences SET image_url = NULL, metadata = '{"imageCredit": {"author": "Thomas Wolf", "license": "CC BY-SA 3.0 de"}}' WHERE id = $1`, [COLOGNE],
    );
    await pool.query(
      `INSERT INTO experience_held_decisions (experience_id, field, answer, value) VALUES ($1, 'imageUrl', 'refused', to_jsonb($2::text))`,
      [COLOGNE, file('repair')],
    );
    const shown = async () => (await pool.query(
      `SELECT image_url AS image, metadata -> 'imageCredit' AS credit FROM experiences WHERE id = $1`, [COLOGNE],
    )).rows[0];
    const dom = { id: COLOGNE, external_id: ITEM[COLOGNE] };
    expect(await writeFoundPicture(dom, file('repair'), creditOnFilePage(file('repair')))).toBe('declined');
    expect(await shown()).toMatchObject({ image: null });
    expect(await writeFoundPicture(dom, file('another'), creditOnFilePage(file('another')))).toBe('written');
    // The stored credit goes whole: Thomas Wolf took another photo.
    expect(await shown()).toEqual({ image: file('another'), credit: creditOnFilePage(file('another')) });
    // So it does where no record of the item is there to say the picture's credit.
    expect(await writeFoundPicture({ id: COLOGNE, external_id: 'Q999999' }, file('third'), creditOnFilePage(file('third')))).toBe('written');
    expect(await shown()).toEqual({ image: file('third'), credit: creditOnFilePage(file('third')) });
  });

  describe('for a component of a serial site, by its own hold', () => {
    const KARNAK: ComponentLine = { ref: '93450-001', name: 'Temple of Karnak', lon: 32.6573, lat: 25.7188 };
    const LUXOR: ComponentLine = { ref: '93450-002', name: 'Luxor Temple', lon: 32.6391, lat: 25.6995 };
    const MOVED = { ...KARNAK, name: 'Precinct of Amun-Re', lon: 32.6673 };
    const gate = (on: boolean) => pool.query('UPDATE experience_sources SET requires_curation = $2 WHERE id = $1', [sources[HERITAGE], on]);
    const write = (lines: ComponentLine[]) => writeComponentLines(THEBES, lines, { sourceId: sources[HERITAGE], syncLogId: null });

    async function karnak() {
      return (await pool.query<{ id: number; name: string | null; lon: number | null; agrees: boolean }>(
        `SELECT id, accepted_name AS name, ST_X(accepted_location) AS lon,
                (accepted_name, accepted_location) IS NOT DISTINCT FROM (reported_name, reported_location) AS agrees
           FROM source_records WHERE whole_id = $1 AND external_id = $2`, [THEBES, KARNAK.ref],
      )).rows[0];
    }

    beforeEach(() => place(THEBES, [[HERITAGE, '93450', 'auto']]));
    afterEach(() => gate(false));

    it('with its view where the source holds nothing', async () => {
      await write([KARNAK, LUXOR]);
      expect(await karnak()).toMatchObject({ name: 'Temple of Karnak', lon: KARNAK.lon, agrees: true });
      await write([MOVED, LUXOR]);
      expect(await karnak()).toMatchObject({ name: 'Precinct of Amun-Re', lon: MOVED.lon, agrees: true });
      // The line leaves the list: its record holds no view, nor an accepted one; what its item gave is not the list's, and stays.
      await pool.query(
        `UPDATE source_records SET reported_subtitle = 'temple complex in Egypt', accepted_subtitle = 'temple complex in Egypt'
          WHERE whole_id = $1 AND external_id = $2`, [THEBES, KARNAK.ref],
      );
      await write([LUXOR, { ...LUXOR, ref: '93450-003', name: 'Valley of the Kings', lon: 32.6014, lat: 25.7402 }]);
      expect(await karnak()).toMatchObject({ name: null, lon: null });
      expect((await pool.query(
        'SELECT reported_subtitle, accepted_subtitle FROM source_records WHERE whole_id = $1 AND external_id = $2', [THEBES, KARNAK.ref],
      )).rows[0]).toEqual({ reported_subtitle: 'temple complex in Egypt', accepted_subtitle: 'temple complex in Egypt' });
    });

    describe('that Archaeology holds too, by the same item', () => {
      const ITEM_OF_KARNAK = 'Q93450001';
      const FIRST = 'https://en.wikipedia.org/wiki/Karnak';
      const SECOND = 'https://en.wikipedia.org/wiki/Precinct_of_Amun-Re';
      const PICTURE_CREDIT = creditOf('First photographer');

      /** The World Heritage run's pass over Karnak's item. */
      const itemGives = (articleUrl: string, subtitle = 'temple complex in Egypt') => writeComponentContents(
        THEBES, [{ ref: KARNAK.ref, imageUrl: file('karnak'), imageCredit: { ...PICTURE_CREDIT, licenseUrl: null, detailsUrl: null }, subtitle, articleUrl, websiteUrl: null }],
        { sourceId: sources[HERITAGE], syncLogId: null },
      );
      /** Archaeology's run over the same item. */
      const archaeologyReads = (placeId: number, wikipediaUrl: string) => run(ARCHAEOLOGY, placeId, {
        name: 'Karnak', subtitle: 'temple complex in Egypt', lon: KARNAK.lon, lat: KARNAK.lat, imageUrl: file('karnak'),
        metadata: { imageCredit: { ...PICTURE_CREDIT, licenseUrl: null, detailsUrl: null }, wikipediaUrl },
      }, ITEM_OF_KARNAK);
      const componentArticle = async () => (await pool.query<{ reported: string; accepted: string | null; subtitle: string | null; written: string }>(
        `SELECT reported_wikipedia_url AS reported, accepted_wikipedia_url AS accepted, accepted_subtitle AS subtitle, xmin::text AS written
           FROM source_records WHERE whole_id = $1 AND external_id = $2`, [THEBES, KARNAK.ref],
      )).rows[0];

      /** Karnak as both know it, with its first article, still waiting in Archaeology. Answers the part's id. */
      async function arriving(): Promise<number> {
        await write([KARNAK, LUXOR]);
        const { rows: [{ part }] } = await pool.query<{ part: number }>(
          `UPDATE source_records SET wikidata_items = ARRAY[$3] WHERE whole_id = $1 AND external_id = $2 RETURNING experience_id AS part`,
          [THEBES, KARNAK.ref, ITEM_OF_KARNAK],
        );
        await itemGives(FIRST);
        await pool.query(
          `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state)
           SELECT $1, s.kind_id, s.id, $3, 'pending' FROM experience_sources s WHERE s.id = $2`, [part, sources[ARCHAEOLOGY], ITEM_OF_KARNAK],
        );
        await archaeologyReads(part, FIRST);
        return part;
      }

      /** Karnak published in Archaeology. */
      async function twice(): Promise<number> {
        const part = await arriving();
        expect((await publishUnderLock(part, curatorId, null, {})).refusal).toBeUndefined();
        return part;
      }

      it('not past its gate: an article Archaeology holds, until a curator publishes it there', async () => {
        const part = await twice();
        const { held, log } = await archaeologyReads(part, SECOND);
        expect(held).toEqual(['metadata.wikipediaUrl']);
        await itemGives(SECOND);
        const waiting = await componentArticle();
        expect(waiting).toMatchObject({ reported: SECOND, accepted: FIRST, subtitle: 'temple complex in Egypt' });
        // The same run again writes nothing.
        await itemGives(SECOND);
        expect(await componentArticle()).toEqual(waiting);

        const { refusal } = await publishUnderLock(part, curatorId, null, { expectedSyncLogId: log });
        expect(refusal).toBeUndefined();
        expect(await componentArticle()).toMatchObject({ reported: SECOND, accepted: SECOND });
      });

      it('nor one a curator refused there', async () => {
        const part = await twice();
        await pool.query(
          `INSERT INTO experience_held_decisions (experience_id, field, answer, value) VALUES ($1, 'metadata.wikipediaUrl', 'refused', $2::jsonb)`,
          [part, JSON.stringify(SECOND)],
        );
        await archaeologyReads(part, SECOND);
        await itemGives(SECOND);
        expect(await componentArticle()).toMatchObject({ reported: SECOND, accepted: FIRST });
      });

      it('and by its own hold while Archaeology has not published it', async () => {
        await arriving();
        await itemGives(SECOND);
        expect(await componentArticle()).toMatchObject({ reported: SECOND, accepted: SECOND });
      });

      it("a picture repair's for the item, on both records", async () => {
        const part = await twice();
        expect(await writeFoundPicture({ id: part, external_id: ITEM_OF_KARNAK }, file('repair'), {
          author: 'Repairer', license: 'CC0', licenseUrl: null, detailsUrl: null, attributionRequired: false,
        })).toBe('written');
        expect((await pool.query(
          `SELECT accepted_image_url AS image, accepted_image_credit ->> 'author' AS author FROM source_records WHERE experience_id = $1 ORDER BY id`, [part],
        )).rows).toEqual([{ image: file('repair'), author: 'Repairer' }, { image: file('repair'), author: 'Repairer' }]);
      });
    });

    it('not while its line is held, and then the field a curator publishes', async () => {
      await write([KARNAK, LUXOR]);
      await gate(true);
      await write([MOVED, LUXOR]);
      const held = await karnak();
      expect(held).toMatchObject({ name: 'Temple of Karnak', lon: KARNAK.lon, agrees: true });

      await inTransaction(async client => writeHeldLineFields(
        client, (await lockExperience(client, THEBES))!.lock, held.id, [{ field: 'name', value: MOVED.name }],
      ));
      expect(await karnak()).toMatchObject({ name: 'Precinct of Amun-Re', lon: KARNAK.lon, agrees: true });
    });
  });

  it('and stays with its record when places merge and when the merge is undone', async () => {
    await published(MONUMENTS, MARBLE_ARCH);
    await run(MONUMENTS, MARBLE_ARCH, RENAMED);
    await published(WORSHIP, SHANTI);

    const { result, refusal } = await mergePlaces({ survivorId: SHANTI, foldedId: MARBLE_ARCH, mergedBy: curatorId, reason: 'curator' });
    expect(refusal).toBeUndefined();
    expect(await accepted(MONUMENTS, ITEM[MARBLE_ARCH])).toEqual(firstOf(MARBLE_ARCH));
    expect(await accepted(WORSHIP, ITEM[SHANTI])).toEqual(firstOf(SHANTI));

    expect((await undoMerge(result!.mergeId, curatorId)).refusal).toBeUndefined();
    expect(await accepted(MONUMENTS, ITEM[MARBLE_ARCH])).toEqual(firstOf(MARBLE_ARCH));
  });
});
