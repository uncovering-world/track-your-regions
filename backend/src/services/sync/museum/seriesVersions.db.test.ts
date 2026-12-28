import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { pool } from '../../../db/index.js';
import { upsertVenueTreasures } from './treasureWriter.js';
import type { ProcessedContent } from '../types.js';

/**
 * A version takes the place of the series a museum shows (#1733, ADR-0340),
 * executed against PostgreSQL through the run's own upsert. The museum is MoMA
 * as readers see it, verified in Art Museums, a gated source: where they see
 * the series there, its version is written readable and the series goes in the
 * same run, and anywhere else the version meets the gate as a new work. The
 * ids are the fixture's, deleted before and after.
 */

const MOMA = 9620;
const painting = (ref: string, name: string, more: Partial<ProcessedContent> = {}): ProcessedContent => ({
  externalId: `Q9620-${ref}-fixture`, name, treasureType: 'painting', artists: [], made: null, imageUrl: null, sitelinksCount: 30, ...more,
});
const DANCE = painting('dance', 'Dance', { treasureType: 'painting series' });
const DANCE_I = painting('dance-i', 'Dance (I)', { versionOf: [DANCE.externalId] });
const STARRY_NIGHT = painting('starry', 'The Starry Night');
const OTHER = painting('other', 'A new work that stands for no series');
const LENT = painting('lent', 'A work the source no longer places here');
const WORKS = [DANCE, DANCE_I, STARRY_NIGHT, OTHER, LENT].map((work) => work.externalId);

let source: { id: number; kind_id: number };
const logs: number[] = [];

async function clear(): Promise<void> {
  await pool.query('DELETE FROM treasures WHERE external_id = ANY($1::text[])', [WORKS]);
  await pool.query('DELETE FROM experiences WHERE id = $1', [MOMA]);
  await pool.query('DELETE FROM experience_sync_logs WHERE id = ANY($1::int[])', [logs]);
  logs.length = 0;
}

async function run(works: ProcessedContent[], placedElsewhere: string[] = []) {
  const log = (await pool.query<{ id: number }>(
    `INSERT INTO experience_sync_logs (source_id, status, started_at, mode) VALUES ($1, 'running', NOW(), 'live') RETURNING id`,
    [source.id],
  )).rows[0].id;
  logs.push(log);
  return upsertVenueTreasures(MOMA, works, { fetched: new Map(), stored: new Map() },
    { syncLogId: log, withdrawalSkippedReason: null, sourceId: source.id }, placedElsewhere);
}

/** What a reader sees on the museum's wall. */
const wall = async () => (await pool.query<{ name: string }>(
  `SELECT t.name FROM experience_treasures et JOIN treasures t ON t.id = et.treasure_id
    WHERE et.experience_id = $1 AND et.missing_since IS NULL
      AND et.curation_state <> 'pending' AND t.curation_state <> 'pending' ORDER BY t.name`, [MOMA],
)).rows.map((row) => row.name);

/** Each work at the museum: its link's state and its own, whether a curator turned it down here, and whether the link is marked. */
const links = async () => Object.fromEntries((await pool.query<{ name: string; link: string; work: string; refused: boolean; gone: boolean }>(
  `SELECT t.name, et.curation_state AS link, t.curation_state AS work, et.refused_at IS NOT NULL AS refused, et.missing_since IS NOT NULL AS gone
     FROM experience_treasures et JOIN treasures t ON t.id = et.treasure_id
    WHERE et.experience_id = $1`, [MOMA],
)).rows.map(({ name, ...row }) => [name, row]));

const shown = { link: 'auto', work: 'auto', refused: false, gone: false };
const held = { link: 'pending', work: 'pending', refused: false, gone: false };
const NOTHING = { added: [], withdrawn: [], returned: [], changed: [] };

/** A curator turns the work down at the museum, as the refusal writes it. */
const refuse = (work: ProcessedContent) => pool.query(
  `UPDATE experience_treasures SET curation_state = 'pending', refused_at = NOW()
    WHERE experience_id = $1 AND treasure_id = (SELECT id FROM treasures WHERE external_id = $2)`, [MOMA, work.externalId],
);

/** A work the catalogue holds unread, as another museum's arrival leaves it. */
const storedUnread = (work: ProcessedContent) => pool.query(
  "INSERT INTO treasures (external_id, name, treasure_type, curation_state) VALUES ($1, $2, 'painting', 'pending')", [work.externalId, work.name],
);

beforeEach(async () => {
  source = (await pool.query("SELECT id, kind_id FROM experience_sources WHERE name = 'Art Museums' AND requires_curation")).rows[0];
  expect(source, 'the fixture needs Art Museums gated').toBeDefined();
  await clear();
  await pool.query(
    "INSERT INTO experiences (id, name, location) VALUES ($1, 'Museum of Modern Art', ST_SetSRID(ST_MakePoint(-73.9776, 40.7614), 4326))", [MOMA],
  );
  await pool.query(
    `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, admission, curation_state, published_at)
     VALUES ($1, $2, $3, 'Q9620901', 'admitted', 'verified', NOW())`, [MOMA, source.kind_id, source.id],
  );
});

afterAll(async () => {
  await clear();
  await pool.end();
});

describe('a series whose version a museum holds', () => {
  it('gives its place to the version in one run, unasked, where readers see the series', async () => {
    await run([DANCE, STARRY_NIGHT, LENT]);

    // Beside it a work that stands for no series, held as any new work is.
    const swapped = await run([DANCE_I, STARRY_NIGHT, OTHER]);

    expect(swapped.added.map((item) => item.name)).toEqual([DANCE_I.name, OTHER.name]);
    expect(swapped.withdrawn.map((item) => item.name).sort()).toEqual([LENT.name, DANCE.name].sort());
    expect(await wall()).toEqual([DANCE_I.name, STARRY_NIGHT.name]);
    const after = await links();
    expect(after[DANCE_I.name]).toEqual(shown);
    expect(after[DANCE.name]).toEqual({ ...shown, gone: true });
    expect(after[OTHER.name]).toEqual(held);

    // The series is off the wall now, and the version that passed stays as it is.
    expect(await run([DANCE_I, STARRY_NIGHT, OTHER])).toEqual(NOTHING);
    expect(await links()).toEqual(after);
  });

  it('leaves though it stays at another museum that no reader sees yet', async () => {
    await run([DANCE, STARRY_NIGHT, LENT]);

    const swapped = await run([DANCE_I, STARRY_NIGHT], [DANCE.externalId, LENT.externalId]);

    // A work that merely moved there is still held on this wall.
    expect(swapped.withdrawn.map((item) => item.name)).toEqual([DANCE.name]);
    expect(await wall()).toEqual([DANCE_I.name, LENT.name, STARRY_NIGHT.name].sort());
  });

  it.each([
    ['waits for a curator', async () => { await run([DANCE, STARRY_NIGHT]); }],
    ['waits as a work', async () => { await storedUnread(DANCE); await run([DANCE, STARRY_NIGHT]); }],
    ['was refused by a curator', async () => { await run([DANCE, STARRY_NIGHT]); await refuse(DANCE); }],
    ['is off the wall already', async () => { await run([DANCE, STARRY_NIGHT]); await run([STARRY_NIGHT]); }],
  ])('leaves the version to the gate where the series %s', async (_, before) => {
    // A museum that shows a work already, so nothing here is its first.
    await run([STARRY_NIGHT]);
    await before();

    await run([DANCE_I, STARRY_NIGHT]);

    expect((await links())[DANCE_I.name]).toEqual(held);
    expect(await wall()).toEqual([STARRY_NIGHT.name]);
  });

  it('keeps its place where a curator refused the version', async () => {
    await run([DANCE, STARRY_NIGHT]);
    await storedUnread(DANCE_I);
    await pool.query(
      `INSERT INTO experience_treasures (experience_id, treasure_id, curation_state, refused_at)
       SELECT $1, id, 'pending', NOW() FROM treasures WHERE external_id = $2`, [MOMA, DANCE_I.externalId],
    );

    const swapped = await run([DANCE_I, STARRY_NIGHT]);

    expect(swapped).toEqual(NOTHING);
    expect((await links())[DANCE_I.name]).toEqual({ ...held, refused: true });
    expect(await wall()).toEqual([DANCE.name, STARRY_NIGHT.name]);
  });

  it('keeps its place while the version is a work stored unread, until a curator passes it', async () => {
    await run([DANCE, STARRY_NIGHT]);
    await storedUnread(DANCE_I);

    expect((await run([DANCE_I, STARRY_NIGHT])).withdrawn).toEqual([]);
    expect((await links())[DANCE_I.name]).toEqual({ ...held, link: 'auto' });
    expect(await wall()).toEqual([DANCE.name, STARRY_NIGHT.name]);

    await pool.query("UPDATE treasures SET curation_state = 'verified' WHERE external_id = $1", [DANCE_I.externalId]);

    expect((await run([DANCE_I, STARRY_NIGHT])).withdrawn.map((item) => item.name)).toEqual([DANCE.name]);
    expect(await wall()).toEqual([DANCE_I.name, STARRY_NIGHT.name]);
  });
});
