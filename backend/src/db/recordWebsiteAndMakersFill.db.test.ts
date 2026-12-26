import { readFileSync } from 'node:fs';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { repoFile } from '../testSupport/repoFile.js';
import { writeComponentLines } from '../services/sync/componentLineWriter.js';
import { insertChange } from '../testSupport/changes.js';
import { pool } from './index.js';

/**
 * Migration 368's fill of what each record's source says of the website and of
 * what is accepted of its makers (#3549), executed against PostgreSQL over
 * places as the runs before it left them: both on the place. Goes with the migration's file when it
 * is folded into db/init (db/migrations/README.md § The baseline).
 */

const PLACE = 93470;
const WHOLE = 93471;
const SITE = 'https://dom.example/';
const FILL = readFileSync(repoFile('db', 'migrations', '368-each-record-keeps-its-website-and-makers.sql'), 'utf8');

const logs: number[] = [];

const clear = async () => {
  await pool.query('DELETE FROM experiences WHERE id = $1 OR id IN (SELECT part_id FROM experience_parts WHERE whole_id = $2)', [PLACE, WHOLE]);
  await pool.query('DELETE FROM experiences WHERE id = $1', [WHOLE]);
  await pool.query('DELETE FROM experience_sync_logs WHERE id = ANY($1::int[])', [logs.splice(0)]);
};

/** A run of `source` whose website for the place waits for a curator, beside its last record of the place. */
async function heldBy(source: string, old: string | null, proposed: string | null): Promise<void> {
  const log = (await pool.query<{ id: number }>(
    "INSERT INTO experience_sync_logs (source_id, status, completed_at) SELECT id, 'success', NOW() FROM experience_sources WHERE name = $1 RETURNING id", [source],
  )).rows[0].id;
  logs.push(log);
  await insertChange(pool, { syncLogId: log, experienceId: PLACE, externalId: 'Q93470001', fields: [
    { field: 'name', old: 'Dom', new: 'Cologne Cathedral', held: true },
    { field: 'metadata.website', old, new: proposed ?? undefined, held: true },
  ] });
  await pool.query(
    'UPDATE source_records r SET pending_change_sync_log_id = $2 FROM experience_sources s WHERE s.id = r.source_id AND r.experience_id = $1 AND s.name = $3',
    [PLACE, log, source],
  );
}

/** The place with a record of each source named, none of which says anything of a website. */
async function place(website: string | null, claims: string[], sources: readonly string[]): Promise<void> {
  await pool.query(
    `INSERT INTO experiences (id, name, location, metadata, curated_fields)
     VALUES ($1, 'Cologne Cathedral', ST_SetSRID(ST_MakePoint(6.9583, 50.9413), 4326), jsonb_build_object('website', $2::text), $3)`,
    [PLACE, website, claims],
  );
  await pool.query(
    `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at, reported_name)
     SELECT $1, s.kind_id, s.id, CASE WHEN s.id_scheme = 'wikidata' THEN 'Q93470001' ELSE '93470' END, 'auto', NOW(), 'Cologne Cathedral'
       FROM experience_sources s WHERE s.name = ANY($2)`, [PLACE, sources],
  );
}

const read = async () => Object.fromEntries((await pool.query<{ name: string; reported: string | null; accepted: string | null }>(
  `SELECT s.name, r.reported_website AS reported, r.accepted_website AS accepted
     FROM source_records r JOIN experience_sources s ON s.id = r.source_id WHERE r.experience_id = $1`, [PLACE],
)).rows.map(row => [row.name, [row.reported, row.accepted]]));

beforeEach(clear);
afterAll(async () => {
  await clear();
  await pool.end();
});

describe("the fill of each record's website and makers (migration 368)", () => {
  it('gives the records that read an item what the place holds, so the derivation shows it again, and the World Heritage list none', async () => {
    await place(SITE, [], ['UNESCO World Heritage Sites', 'Places of worship', 'Towers']);
    await pool.query(FILL);
    const filled = { 'UNESCO World Heritage Sites': [null, null], 'Places of worship': [SITE, SITE], Towers: [SITE, SITE] };
    expect(await read()).toEqual(filled);
    await pool.query("UPDATE source_records SET accepted_name = reported_name WHERE experience_id = $1", [PLACE]);
    expect((await pool.query("SELECT metadata ->> 'website' AS website FROM experiences WHERE id = $1", [PLACE])).rows).toEqual([{ website: SITE }]);

    // A second pass takes nothing back from a record a run or a curator has written since.
    await pool.query("UPDATE source_records SET reported_website = 'https://new.example/' WHERE experience_id = $1 AND reported_website IS NOT NULL", [PLACE]);
    await pool.query(FILL);
    expect((await read()).Towers).toEqual(['https://new.example/', SITE]);
  });

  it("takes neither a curator's own website for a source's, nor none for one", async () => {
    await place(SITE, ['metadata.website'], ['Places of worship']);
    await pool.query(FILL);
    expect(await read()).toEqual({ 'Places of worship': [null, null] });
    await clear();
    await place(null, [], ['Places of worship']);
    await pool.query(FILL);
    expect(await read()).toEqual({ 'Places of worship': [null, null] });
  });

  it('gives the record whose website waits for a curator the one its run read, and leaves the shown one accepted', async () => {
    const NEW = 'https://new.example/';
    const shown = async () => {
      await pool.query('UPDATE source_records SET accepted_name = reported_name WHERE experience_id = $1', [PLACE]);
      return (await pool.query<{ website: string | null }>("SELECT metadata ->> 'website' AS website FROM experiences WHERE id = $1", [PLACE])).rows[0].website;
    };
    for (const [held, proposed] of [[SITE, NEW], [SITE, null], [null, NEW]]) {
      await clear();
      await place(held, [], ['UNESCO World Heritage Sites', 'Places of worship', 'Towers']);
      await heldBy('Towers', held, proposed);
      // Read twice, as a re-run of the migration does.
      for (let pass = 0; pass < 2; pass += 1) {
        await pool.query(FILL);
        expect(await read()).toEqual({
          'UNESCO World Heritage Sites': [null, null], 'Places of worship': [held, held], Towers: [proposed, held],
        });
      }
      expect(await shown()).toBe(held);
    }
  });

  it('keeps the website of a part whose record in a kind waits, on its line of the same item and on no other', async () => {
    const KIND = { name: 'Towers', item: 'Q93470001' };
    const part = async (item: string, state: string, change = '') => {
      await clear();
      await pool.query("INSERT INTO experiences (id, name, location) VALUES ($1, 'Fixture Site', ST_SetSRID(ST_MakePoint(6.95, 50.94), 4326))", [WHOLE]);
      const { rows: [heritage] } = await pool.query<{ source: number }>(
        `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at, reported_name, accepted_name)
         SELECT $1, kind_id, id, '93471', 'auto', NOW(), 'Fixture Site', 'Fixture Site' FROM experience_sources WHERE name = 'UNESCO World Heritage Sites' RETURNING source_id AS source`, [WHOLE],
      );
      await writeComponentLines(WHOLE, [{ ref: '93471-001', name: 'A tower', lon: 6.95, lat: 50.94 }, { ref: '93471-002', name: 'A gate', lon: 6.97, lat: 50.95 }],
        { sourceId: heritage.source, syncLogId: null });
      const { rows: [{ id }] } = await pool.query<{ id: number }>(
        "UPDATE source_records SET wikidata_items = ARRAY[$2] WHERE whole_id = $1 AND external_id = '93471-001' RETURNING experience_id AS id", [WHOLE, item],
      );
      await pool.query(
        `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at, reported_name, accepted_name)
         SELECT $1, kind_id, id, $3, $4::text, CASE WHEN $4::text = 'auto' THEN NOW() END, 'A tower', 'A tower' FROM experience_sources WHERE name = $2`, [id, KIND.name, KIND.item, state],
      );
      if (change) await pool.query(`UPDATE source_records SET ${change} WHERE whole_id = $1 AND external_id = '93471-001'`, [WHOLE]);
      await pool.query("UPDATE experiences SET metadata = coalesce(metadata, '{}') || jsonb_build_object('website', $2::text) WHERE id = $1", [id, SITE]);
      await pool.query(FILL);
      await pool.query('SELECT settle_shown_values(ARRAY[$1::int])', [id]);
      const held = (await pool.query<{ line: boolean; reported: string | null; accepted: string | null }>(
        'SELECT whole_id IS NOT NULL AS line, reported_website AS reported, accepted_website AS accepted FROM source_records WHERE experience_id = $1 ORDER BY line', [id],
      )).rows.map(row => [row.reported, row.accepted]);
      const shown = (await pool.query<{ website: string | null }>("SELECT metadata ->> 'website' AS website FROM experiences WHERE id = $1", [id])).rows[0].website;
      return { held, shown };
    };
    expect(await part(KIND.item, 'pending')).toEqual({ held: [[SITE, SITE], [SITE, SITE]], shown: SITE });
    expect(await part('Q93470009', 'pending')).toEqual({ held: [[SITE, SITE], [null, null]], shown: null });
    // One a kind's record gives already, and a line the site's list dropped, take none.
    expect(await part(KIND.item, 'auto')).toEqual({ held: [[SITE, SITE], [null, null]], shown: SITE });
    expect((await part(KIND.item, 'pending', 'missing_since = NOW()')).held).toEqual([[SITE, SITE], [null, null]]);
  });

  it("accepts the makers the place holds of the records that read them, an empty list included, and none of a curator's", async () => {
    const HELD = [{ role: 'architect', label: 'Fixture Gerhard', item: 'Q93470101', article: 'https://en.wikipedia.org/wiki/Fixture_Gerhard', attributed: true }, { role: 'creator', label: 'Fixture Arnold' }];
    const accepted = async () => Object.fromEntries((await pool.query<{ name: string; makers: unknown }>(
      'SELECT s.name, r.accepted_makers AS makers FROM source_records r JOIN experience_sources s ON s.id = r.source_id WHERE r.experience_id = $1', [PLACE],
    )).rows.map(row => [row.name, row.makers]));
    const read = (claims: string[], made: boolean) => clear().then(() => place(null, claims, ['Places of worship', 'Art Museums'])).then(async () => {
      if (made) await pool.query(
        `INSERT INTO experience_makers (experience_id, ordinal, maker_item, maker_label, role, maker_article_url, attributed)
         VALUES ($1, 0, 'Q93470101', 'Fixture Gerhard', 'architect', 'https://en.wikipedia.org/wiki/Fixture_Gerhard', true), ($1, 1, NULL, 'Fixture Arnold', 'creator', NULL, false)`, [PLACE],
      );
      await pool.query(
        "UPDATE source_records r SET reported_makers = '[]' FROM experience_sources s WHERE s.id = r.source_id AND r.experience_id = $1 AND s.name = 'Places of worship'", [PLACE],
      );
      await pool.query(FILL);
      return accepted();
    });
    expect(await read([], true)).toEqual({ 'Places of worship': HELD, 'Art Museums': null });
    // Shown again as it was, and not taken twice.
    await pool.query("UPDATE source_records SET accepted_name = reported_name WHERE experience_id = $1", [PLACE]);
    expect((await pool.query('SELECT makers_of_place($1) AS makers', [PLACE])).rows).toEqual([{ makers: HELD }]);
    await pool.query("UPDATE source_records SET accepted_makers = '[]' WHERE accepted_makers IS NOT NULL AND experience_id = $1", [PLACE]);
    await pool.query("INSERT INTO experience_makers (experience_id, ordinal, maker_label, role) VALUES ($1, 0, 'Fixture Arnold', 'creator')", [PLACE]);
    await pool.query(FILL);
    expect((await accepted())['Places of worship']).toEqual([]);
    expect(await read([], false)).toEqual({ 'Places of worship': [], 'Art Museums': null });
    expect(await read(['makers'], true)).toEqual({ 'Places of worship': null, 'Art Museums': null });
  });
});
