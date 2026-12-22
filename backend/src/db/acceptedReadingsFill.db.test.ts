import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { insertChange, type SpecField } from '../testSupport/changes.js';
import { repoFile } from '../testSupport/repoFile.js';
import { pool } from './index.js';

/**
 * Migration 345's fill of the accepted readings (ADR-0287), executed against
 * PostgreSQL over records as the runs before it left them: what the gate holds,
 * and what a curator turned down, is told from what is only another source's
 * value shown. Goes with the migration's file when it is folded into db/init
 * (db/migrations/README.md § The baseline).
 *
 * The cases are the development catalogue's own: Marble Arch waits to be named
 * "Marble Arch (London)", Shanti Stupa in Pokhara lost its picture in both its
 * kinds. Cologne Cathedral stands for a place two sources name apart, as Nemrut
 * Dağ is "Mount Nemrut" to Archaeology and shown under the World Heritage
 * list's name. Riesi is a pile dwelling of the World Heritage
 * list, whose item gives it its subtitle. Ids are the fixture's own.
 */

const MARBLE_ARCH = 93460;
const SHANTI = 93461;
const COLOGNE = 93462;
const PILES = 93463;
const RIESI = 93464;
const OTHER_SITE = 93465;
const PLACES = [MARBLE_ARCH, SHANTI, COLOGNE, RIESI, PILES, OTHER_SITE];
const MIGRATION = readFileSync(repoFile('db', 'migrations', '345-accepted-readings.sql'), 'utf8');
const PICTURE = 'http://commons.wikimedia.org/wiki/Special:FilePath/Pokhara-Shanti-Stupa.jpg';
const CREDIT = { author: 'PageantUpdatess', license: 'CC BY-SA 4.0' };
const ARTICLE = 'https://en.wikipedia.org/wiki/Marble_Arch';

let sources: Record<string, number> = {};
let logId = 0;

async function clear(): Promise<void> {
  await pool.query('DELETE FROM experiences WHERE id = ANY($1::int[])', [PLACES]);
  await pool.query('DELETE FROM experience_sync_logs WHERE id = $1', [logId]);
}

async function place(id: number, name: string, columns: { image?: string; metadata?: object } = {}): Promise<void> {
  await pool.query(
    `INSERT INTO experiences (id, name, image_url, metadata, location) VALUES ($1, $2, $3, $4, ST_SetSRID(ST_MakePoint(6.9583, 50.9413), 4326))`,
    [id, name, columns.image ?? null, JSON.stringify(columns.metadata ?? {})],
  );
}

/** A record as a run before the migration left it: a view, and nothing accepted. */
async function record(
  placeId: number, source: string, externalId: string,
  view: { name: string; image?: string; article?: string; lon?: number }, { state = 'auto', held = false } = {},
): Promise<number> {
  return (await pool.query<{ id: number }>(
    `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at, reported_name,
                                 reported_image_url, reported_wikipedia_url, reported_location, pending_change_sync_log_id)
     SELECT $1, s.kind_id, s.id, $3, $4::text, CASE WHEN $4::text = 'auto' THEN NOW() END, $5, $6, $7,
            ST_SetSRID(ST_MakePoint($8, 50.9413), 4326), $9
       FROM experience_sources s WHERE s.id = $2 RETURNING id`,
    [placeId, sources[source], externalId, state, view.name, view.image ?? null, view.article ?? null, view.lon ?? 6.9583,
      held ? logId : null],
  )).rows[0].id;
}

/** Riesi as a part of a site, its record of the site's line naming the item. */
async function component(siteId: number, item: string): Promise<number> {
  await pool.query(`INSERT INTO experience_parts (whole_id, part_id, reason) VALUES ($1, $2, 'component')`, [siteId, RIESI]);
  return (await pool.query<{ id: number }>(
    `INSERT INTO source_records (experience_id, whole_id, source_id, external_id, curation_state, published_at, reported_name, reported_location, wikidata_items)
     VALUES ($2, $1::int, 10, $1::int || '-002', 'verified', NOW(), 'Riesi', ST_SetSRID(ST_MakePoint(8.2, 47.3), 4326), ARRAY[$3]) RETURNING id`,
    [siteId, RIESI, item],
  )).rows[0].id;
}

/** What a component's record holds of its item, reported and accepted: subtitle, picture, credit, article. */
const itemReading = async (id: number) => (await pool.query<{ reported: unknown[]; accepted: unknown[] }>(
  `SELECT jsonb_build_array(reported_subtitle, reported_image_url, reported_image_credit, reported_wikipedia_url) AS reported,
          jsonb_build_array(accepted_subtitle, accepted_image_url, accepted_image_credit, accepted_wikipedia_url) AS accepted
     FROM source_records WHERE id = $1`, [id],
)).rows[0];

const change = (placeId: number, fields: SpecField[]) => insertChange(pool, { syncLogId: logId, experienceId: placeId, externalId: `${placeId}`, fields });

async function accepted(id: number) {
  return (await pool.query(
    `SELECT accepted_name AS name, accepted_image_url AS image, accepted_image_credit AS credit, accepted_wikipedia_url AS article,
            ST_X(accepted_location) AS lon FROM source_records WHERE id = $1`, [id],
  )).rows[0];
}

const fill = () => pool.query(MIGRATION);

beforeAll(async () => {
  sources = Object.fromEntries((await pool.query<{ id: number; name: string }>('SELECT id, name FROM experience_sources')).rows
    .map(row => [row.name, row.id]));
});

beforeEach(async () => {
  await clear();
  logId = (await pool.query<{ id: number }>(
    `INSERT INTO experience_sync_logs (source_id, status, completed_at) VALUES ($1, 'success', NOW()) RETURNING id`, [sources['Monuments & memorials']],
  )).rows[0].id;
});

afterAll(async () => {
  await clear();
  await pool.end();
});

describe('the fill of the accepted readings (migration 345)', () => {
  it('accepts what nobody holds, another name than the place shows included', async () => {
    await place(COLOGNE, 'Cologne Cathedral');
    const worship = await record(COLOGNE, 'Places of worship', 'Q93462001', { name: 'Kölner Dom', lon: 6.9683 });
    const heritage = await record(COLOGNE, 'UNESCO World Heritage Sites', '93462', { name: 'Cologne Cathedral' });
    await fill();
    expect(await accepted(worship)).toMatchObject({ name: 'Kölner Dom', lon: 6.9683 });
    expect(await accepted(heritage)).toMatchObject({ name: 'Cologne Cathedral', lon: 6.9583 });
  });

  it('keeps the name shown for a held one, and accepts no article where the place shows none', async () => {
    await place(MARBLE_ARCH, 'Marble Arch');
    const arch = await record(MARBLE_ARCH, 'Monuments & memorials', 'Q93460001', { name: 'Marble Arch (London)', article: ARTICLE }, { held: true });
    await change(MARBLE_ARCH, [
      { field: 'name', old: 'Marble Arch', new: 'Marble Arch (London)', held: true },
      { field: 'metadata.wikipediaUrl', new: ARTICLE, held: true },
    ]);
    await fill();
    expect(await accepted(arch)).toEqual({ name: 'Marble Arch', image: null, credit: null, article: null, lon: 6.9583 });
  });

  it('accepts a change the gate does not hold: one the run wrote, or one refused by a claim let go since', async () => {
    await place(MARBLE_ARCH, 'The Marble Arch');
    const arch = await record(MARBLE_ARCH, 'Monuments & memorials', 'Q93460001', { name: 'Marble Arch (London)' }, { held: true });
    await change(MARBLE_ARCH, [{ field: 'name', old: 'The Marble Arch', new: 'Marble Arch (London)', curatedConflict: true }]);
    await fill();
    expect(await accepted(arch)).toMatchObject({ name: 'Marble Arch (London)' });
  });

  it('accepts nothing where a curator wrote the value shown: the words are no reading of the source', async () => {
    await place(MARBLE_ARCH, 'The Marble Arch');
    await pool.query(`UPDATE experiences SET curated_fields = '{name}' WHERE id = $1`, [MARBLE_ARCH]);
    const arch = await record(MARBLE_ARCH, 'Monuments & memorials', 'Q93460001', { name: 'Marble Arch (London)' });
    await pool.query(
      `INSERT INTO experience_held_decisions (experience_id, field, answer, value) VALUES ($1, 'name', 'refused', '"Marble Arch (London)"')`,
      [MARBLE_ARCH],
    );
    await fill();
    expect(await accepted(arch)).toMatchObject({ name: null, lon: 6.9583 });
  });

  it('accepts nothing a standing claim refuses, though the gate holds nothing and nobody was asked', async () => {
    await place(MARBLE_ARCH, 'The Marble Arch', { image: PICTURE, metadata: { imageCredit: CREDIT } });
    await pool.query(`UPDATE experiences SET curated_fields = '{name,image_url}' WHERE id = $1`, [MARBLE_ARCH]);
    // The source reports the curator's own picture, under another photographer's name.
    const arch = await record(MARBLE_ARCH, 'Monuments & memorials', 'Q93460001', { name: 'Marble Arch (London)', image: PICTURE, article: ARTICLE });
    await fill();
    expect(await accepted(arch)).toMatchObject({ name: null, image: null, credit: null, article: ARTICLE, lon: 6.9583 });
  });

  it('accepts a coordinate a claim keeps only where it names the same spot, within ten metres', async () => {
    for (const [id, lon, kept] of [[MARBLE_ARCH, 6.95835, 6.95835], [COLOGNE, 6.9593, null]] as const) {
      await place(id, 'A claimed place');
      await pool.query(`UPDATE experiences SET curated_fields = '{location}' WHERE id = $1`, [id]);
      const read = await record(id, 'Monuments & memorials', `Q${id}001`, { name: 'A claimed place', lon });
      await fill();
      expect((await accepted(read)).lon).toBe(kept);
    }
  });

  it('keeps the picture shown, with its credit, for both records of one item, where one holds its removal', async () => {
    await place(SHANTI, 'Shanti Stupa', { image: PICTURE, metadata: { imageCredit: CREDIT } });
    const worship = await record(SHANTI, 'Places of worship', 'Q93461001', { name: 'Shanti Stupa' }, { held: true });
    const tower = await record(SHANTI, 'Towers', 'Q93461001', { name: 'Shanti Stupa' });
    await change(SHANTI, [{ field: 'imageUrl', old: PICTURE, new: null, held: true }]);
    await fill();
    for (const id of [worship, tower]) expect(await accepted(id)).toMatchObject({ image: PICTURE, credit: CREDIT });
  });

  it('accepts nothing where the value shown is another source\'s', async () => {
    await place(COLOGNE, 'Cologne Cathedral');
    const worship = await record(COLOGNE, 'Places of worship', 'Q93462001', { name: 'Kölner Dom' }, { held: true });
    await record(COLOGNE, 'UNESCO World Heritage Sites', '93462', { name: 'Cologne Cathedral' });
    await change(COLOGNE, [{ field: 'name', old: 'Cologne Cathedral', new: 'Kölner Dom', held: true }]);
    await fill();
    expect(await accepted(worship)).toMatchObject({ name: null, lon: 6.9583 });
  });

  it('keeps out the value a curator refused, and that value alone', async () => {
    await place(MARBLE_ARCH, 'Marble Arch');
    const arch = await record(MARBLE_ARCH, 'Monuments & memorials', 'Q93460001', { name: 'Marble Arch (London)', article: ARTICLE });
    const refuse = (field: string, value: string) => pool.query(
      `INSERT INTO experience_held_decisions (experience_id, field, answer, value) VALUES ($1, $2, 'refused', $3::jsonb)`,
      [MARBLE_ARCH, field, JSON.stringify(value)],
    );
    await refuse('name', 'Marble Arch (London)');
    await refuse('metadata.wikipediaUrl', 'https://en.wikipedia.org/wiki/Marble_Arch,_London');
    await fill();
    expect(await accepted(arch)).toMatchObject({ name: 'Marble Arch', article: ARTICLE });
  });

  it('accepts what an unread arrival reports, held or not', async () => {
    await place(COLOGNE, 'Cologne Cathedral');
    const worship = await record(COLOGNE, 'Places of worship', 'Q93462001', { name: 'Kölner Dom' }, { state: 'pending', held: true });
    await change(COLOGNE, [{ field: 'name', old: 'Cologne Cathedral', new: 'Kölner Dom', held: true }]);
    await fill();
    expect(await accepted(worship)).toMatchObject({ name: 'Kölner Dom' });
  });

  describe("a component's reading of its item", () => {
    const SHOWN = ['pile dwelling', PICTURE, CREDIT, ARTICLE];

    beforeEach(async () => {
      await place(PILES, 'Prehistoric Pile Dwellings around the Alps');
      await place(RIESI, 'Riesi', { image: PICTURE, metadata: { imageCredit: CREDIT, wikipediaUrl: ARTICLE } });
      await pool.query(`UPDATE experiences SET subtitle = 'pile dwelling' WHERE id = $1`, [RIESI]);
    });

    it('is what the part shows, except a field a curator claimed', async () => {
      const riesi = await component(PILES, 'Q93463001');
      await pool.query(`UPDATE experiences SET curated_fields = '{subtitle}' WHERE id = $1`, [RIESI]);
      await fill();
      const read = [null, PICTURE, CREDIT, ARTICLE];
      expect(await itemReading(riesi)).toEqual({ reported: read, accepted: read });
    });

    it('is read on a part in a kind only where the kind reads the same item and reports the value shown', async () => {
      const riesi = await component(PILES, 'Q93463001');
      await record(RIESI, 'Archaeology', 'Q93463001', { name: 'Riesi', image: PICTURE, article: 'https://de.wikipedia.org/wiki/Riesi' });
      await fill();
      // The kind reads the item too, so what it has accepted is what the part's record has: its picture with no credit, and its own article.
      expect(await itemReading(riesi)).toEqual({
        reported: [null, PICTURE, CREDIT, null], accepted: [null, PICTURE, null, 'https://de.wikipedia.org/wiki/Riesi'],
      });
    });

    it('is not read off a kind of another item', async () => {
      const riesi = await component(PILES, 'Q93463001');
      await record(RIESI, 'Archaeology', 'Q93463002', { name: 'Riesi', image: PICTURE, article: ARTICLE });
      await fill();
      expect((await itemReading(riesi)).reported).toEqual([null, null, null, null]);
    });

    it('is on both records of a part of two sites that name one item, and on neither where they name two', async () => {
      await place(OTHER_SITE, 'Another site');
      const one = await component(PILES, 'Q93463001');
      const two = await component(OTHER_SITE, 'Q93463002');
      await fill();
      for (const id of [one, two]) expect((await itemReading(id)).reported).toEqual([null, null, null, null]);

      await pool.query(`UPDATE source_records SET wikidata_items = '{Q93463001}' WHERE id = $1`, [two]);
      await fill();
      for (const id of [one, two]) expect(await itemReading(id)).toEqual({ reported: SHOWN, accepted: SHOWN });
    });

    it('takes nothing from a kind whose reading is held: the item is no other source', async () => {
      const riesi = await component(PILES, 'Q93463001');
      const kind = await record(RIESI, 'Archaeology', 'Q93463001', { name: 'Riesi', image: PICTURE, article: 'https://de.wikipedia.org/wiki/Riesi' }, { held: true });
      await pool.query('UPDATE source_records SET reported_wikipedia_url = $2 WHERE id = $1', [riesi, ARTICLE]);
      await change(RIESI, [{ field: 'metadata.wikipediaUrl', old: ARTICLE, new: 'https://de.wikipedia.org/wiki/Riesi', held: true }]);
      await fill();
      expect(await accepted(kind)).toMatchObject({ article: ARTICLE });
      expect((await itemReading(riesi)).accepted[3]).toBe(ARTICLE);
    });

    it('is accepted no further than the kind of the same item has it: an article a curator refused there', async () => {
      const riesi = await component(PILES, 'Q93463001');
      const refused = 'https://de.wikipedia.org/wiki/Riesi';
      await record(RIESI, 'Archaeology', 'Q93463001', { name: 'Riesi', image: PICTURE, article: refused });
      await pool.query('UPDATE source_records SET reported_wikipedia_url = $2 WHERE id = $1', [riesi, refused]);
      await pool.query(
        `INSERT INTO experience_held_decisions (experience_id, field, answer, value) VALUES ($1, 'metadata.wikipediaUrl', 'refused', $2::jsonb)`,
        [RIESI, JSON.stringify(refused)],
      );
      await fill();
      expect((await itemReading(riesi)).accepted[3]).toBe(ARTICLE);
    });
  });

  it('writes nothing else: no place changes, none is marked for pairing, and a second fill writes no row', async () => {
    await place(MARBLE_ARCH, 'Marble Arch');
    await record(MARBLE_ARCH, 'Monuments & memorials', 'Q93460001', { name: 'Marble Arch (London)' }, { held: true });
    await change(MARBLE_ARCH, [{ field: 'name', old: 'Marble Arch', new: 'Marble Arch (London)', held: true }]);
    await pool.query('DELETE FROM experience_pairing_due WHERE experience_id = $1', [MARBLE_ARCH]);
    const state = async () => (await pool.query(
      `SELECT to_jsonb(e) AS place, rec.xmin::text AS written,
              (SELECT count(*)::int FROM experience_pairing_due d WHERE d.experience_id = e.id) AS due
         FROM experiences e JOIN source_records rec ON rec.experience_id = e.id WHERE e.id = $1`, [MARBLE_ARCH],
    )).rows[0];

    const before = await state();
    await fill();
    const filled = await state();
    expect(filled).toEqual({ ...before, written: filled.written, due: 0 });
    expect(filled.written).not.toBe(before.written);
    await fill();
    expect(await state()).toEqual(filled);
  });
});
