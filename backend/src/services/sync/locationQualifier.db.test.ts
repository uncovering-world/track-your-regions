import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { pool } from '../../db/index.js';
import { writeComponentLines } from './componentLineWriter.js';

/**
 * A component's name a gated source extended with a qualifier passes the gate
 * (#1353), executed against PostgreSQL: the writer decides it in SQL, on the
 * line's record it updates. The fixture is one of the Wooden Churches of
 * Southern Małopolska as the World Heritage list renamed it on 2026-10-10 —
 * *Church of All Saints* → *Church of All Saints, Blizne* — a part a reader
 * sees, of a site a reader sees, under the World Heritage source gated for
 * the spec. Ids are the fixture's own, deleted before and after.
 */

const CHURCHES = 9850;
const REF = '1053-001';
const LINE = { ref: REF, lon: 21.9725, lat: 49.8986 };
/** The site's second line, so the site is serial and its parts' lines are gated. */
const BINAROWA = { ref: '1053-002', name: 'Church of the Archangel Michael, Binarowa', lon: 21.2286, lat: 49.7556 };
const UNESCO = 1;

const run = { syncLogId: null, sourceId: UNESCO };
let wasGated: boolean;

async function clear(): Promise<void> {
  await pool.query('DELETE FROM experiences WHERE id IN (SELECT part_id FROM experience_parts WHERE whole_id = $1)', [CHURCHES]);
  await pool.query('DELETE FROM experiences WHERE id = $1', [CHURCHES]);
}

/** The list's name on the line's record. */
const lineName = async () => (await pool.query<{ name: string }>(
  'SELECT reported_name AS name FROM source_records WHERE source_id = 10 AND whole_id = $1 AND external_id = $2', [CHURCHES, REF],
)).rows[0].name;

/** Set the name the line's record holds, as an earlier run left it. */
const storedName = (name: string | null) => pool.query(
  'UPDATE source_records SET reported_name = $3 WHERE source_id = 10 AND whole_id = $1 AND external_id = $2', [CHURCHES, REF, name],
);

const write = (name: string) => writeComponentLines(CHURCHES, [{ ...LINE, name }, BINAROWA], run);

beforeAll(async () => {
  wasGated = (await pool.query<{ gated: boolean }>(
    'SELECT requires_curation AS gated FROM experience_sources WHERE id = $1', [UNESCO],
  )).rows[0].gated;
  await pool.query('UPDATE experience_sources SET requires_curation = true WHERE id = $1', [UNESCO]);
});

beforeEach(async () => {
  await clear();
  await pool.query(
    `INSERT INTO experiences (id, name, location)
     VALUES ($1, 'Wooden Churches of Southern Małopolska', ST_SetSRID(ST_MakePoint($2, $3), 4326))`,
    [CHURCHES, LINE.lon, LINE.lat],
  );
  await pool.query(
    `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at)
     SELECT $1, s.kind_id, s.id, '9850', 'verified', NOW() FROM experience_sources s WHERE s.id = $2`,
    [CHURCHES, UNESCO],
  );
  await write('Church of All Saints');
  // Read by a curator, so a reader sees the parts and the gate holds what the source changes.
  await pool.query(
    "UPDATE source_records SET curation_state = 'verified', published_at = NOW() WHERE source_id = 10 AND whole_id = $1",
    [CHURCHES],
  );
});

afterAll(async () => {
  await clear();
  await pool.query('UPDATE experience_sources SET requires_curation = $2 WHERE id = $1', [UNESCO, wasGated]);
  await pool.end();
});

describe("a component's name under a gated source (#1353)", () => {
  it('takes a qualifier the source added, written and recorded as passed', async () => {
    const result = await write('Church of All Saints, Blizne');

    expect(await lineName()).toBe('Church of All Saints, Blizne');
    expect(result.delta.changed[0].fields).toEqual([expect.objectContaining({
      field: 'name', held: false, passedTheGate: 'qualifier',
    })]);
  });

  it('holds a name that only begins with the stored one: another dedication', async () => {
    await storedName('Church of St Mary');
    const result = await write('Church of St Mary Magdalene');

    expect(await lineName()).toBe('Church of St Mary');
    expect(result.delta.changed[0].fields).toEqual([expect.objectContaining({ field: 'name', held: true })]);
  });

  it('writes the first name of a line that also moved, and holds the move alone', async () => {
    await storedName(null);
    const result = await writeComponentLines(CHURCHES, [{ ...LINE, lat: LINE.lat + 0.1, name: 'Church of All Saints, Blizne' }, BINAROWA], run);

    expect(await lineName()).toBe('Church of All Saints, Blizne');
    expect(result.delta.changed[0].fields).toEqual([expect.objectContaining({ field: 'location', held: true })]);
  });

  it('holds a name the source replaced', async () => {
    const result = await write('All Saints, Blizne');

    expect(await lineName()).toBe('Church of All Saints');
    expect(result.delta.changed[0].fields).toEqual([expect.objectContaining({ field: 'name', held: true })]);
    expect(result.delta.changed[0].fields[0]).not.toHaveProperty('passedTheGate');
  });
});

describe("a component's name rewritten only in its typesetting (#1834)", () => {
  it('takes the name without the escape the World Heritage list once wrote, recorded as passed', async () => {
    // Pergamon's Maltepe Tumulus, stored with a backslash and a t at the end.
    await storedName('Maltepe Tumulus\\t');
    const result = await write('Maltepe Tumulus');

    expect(await lineName()).toBe('Maltepe Tumulus');
    expect(result.delta.changed[0].fields).toEqual([expect.objectContaining({
      field: 'name', held: false, passedTheGate: 'typography',
    })]);
  });

  it('takes a curly apostrophe made straight, and holds a space put inside a word', async () => {
    await storedName('St Mary’s Church');
    await write("St Mary's Church");
    expect(await lineName()).toBe("St Mary's Church");

    const result = await write("St Ma ry's Church");
    expect(await lineName()).toBe("St Mary's Church");
    expect(result.delta.changed[0].fields).toEqual([expect.objectContaining({ field: 'name', held: true })]);
  });

  it('takes a name rewritten only in its letter case or dash, which the run does not report', async () => {
    await storedName('Church Of All Saints - Blizne');
    const result = await write('Church of All Saints – Blizne');

    expect(await lineName()).toBe('Church of All Saints – Blizne');
    expect(result.delta.changed).toEqual([]);
  });

  it("takes the World Heritage list's name mended on the same line, and holds the defect written back (#1965)", async () => {
    // The Rideau Canal's Shoal Tower, as the list writes it.
    await storedName('Shoal Tower,Kingston');
    const recordOf = async () => (await pool.query<{ id: number }>(
      'SELECT id FROM source_records WHERE source_id = 10 AND whole_id = $1 AND external_id = $2', [CHURCHES, REF],
    )).rows.map(row => row.id);
    const before = await recordOf();
    const result = await write('Shoal Tower, Kingston');

    expect(await lineName()).toBe('Shoal Tower, Kingston');
    expect(result.delta.changed[0].fields).toEqual([expect.objectContaining({
      field: 'name', held: false, passedTheGate: 'typography',
    })]);
    expect(await recordOf()).toEqual(before);

    const back = await write('Shoal Tower,Kingston');
    expect(await lineName()).toBe('Shoal Tower, Kingston');
    expect(back.delta.changed[0].fields).toEqual([expect.objectContaining({ field: 'name', held: true })]);
  });

  it("keeps a curator's name on the part over a typographic rewrite", async () => {
    await storedName('Maltepe Tumulus’');
    await pool.query(
      `UPDATE experiences SET name = 'Maltepe Tumulus’', curated_fields = '{name}'
        WHERE id = (SELECT experience_id FROM source_records WHERE source_id = 10 AND whole_id = $1 AND external_id = $2)`,
      [CHURCHES, REF],
    );
    await write("Maltepe Tumulus'");
    const part = await pool.query<{ name: string }>(
      `SELECT e.name FROM experiences e JOIN source_records rec ON rec.experience_id = e.id
        WHERE rec.source_id = 10 AND rec.whole_id = $1 AND rec.external_id = $2`,
      [CHURCHES, REF],
    );
    expect(part.rows[0].name).toBe('Maltepe Tumulus’');
  });
});
