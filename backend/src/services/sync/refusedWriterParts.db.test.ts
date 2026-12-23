import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { pool } from '../../db/index.js';
import { upsertVenueTreasures } from './museum/treasureWriter.js';
import type { ContentsDelta, ProcessedContent } from './types.js';

/**
 * A work's change on a refused membership (#2393), executed against
 * PostgreSQL, since each work's hold is decided in SQL and the pointer under
 * the place's lock: asked by the kind that placed the work where some kind
 * offers the place, since readers see the work there, and by nobody where no
 * kind does. A place's own field on a refused membership is the upsert's
 * (`experienceUpsert.ts`); a run writes no point of a kind (#2652).
 *
 * The fixture is the Museum of Fine Arts Ghent as the dev catalogue held it on
 * 2026-11-09: refused by Art Museums and offered by no kind, and Art Museums'
 * runs kept proposing Bosch's *Christ Carrying the Cross* as of 1515 rather
 * than 1510. Every source is gated. Ids are the fixture's own, deleted before
 * and after.
 */

const GHENT = 9490;
const GHENT_QID = 'Q9490902';
const WORK_QID = 'Q9490-christ-carrying-the-cross-fixture';

const WORK: ProcessedContent = {
  externalId: WORK_QID,
  name: 'Christ Carrying the Cross',
  treasureType: 'painting',
  artists: ['Hieronymus Bosch'],
  made: { year: 1510, month: null, day: null, span: null, circa: false },
  imageUrl: null,
  sitelinksCount: 20,
};

type Source = { id: number; kind_id: number };
type Admission = 'admitted' | 'refused';
let sources: Record<'archaeology' | 'artMuseums', Source>;
/** Each source's run log: the pointer a run sets names its own run. */
let logs: Record<number, number> = {};

async function sourceNamed(name: string): Promise<Source> {
  const result = await pool.query<Source>(
    'SELECT id, kind_id FROM experience_sources WHERE name = $1 AND requires_curation', [name],
  );
  expect(result.rowCount).toBe(1);
  return result.rows[0];
}

async function clear(): Promise<void> {
  const ids = Object.values(logs);
  await pool.query(
    'UPDATE source_records SET pending_change_sync_log_id = NULL WHERE experience_id = $1',
    [GHENT],
  );
  if (ids.length > 0) await pool.query('DELETE FROM experience_sync_logs WHERE id = ANY($1::int[])', [ids]);
  logs = {};
  await pool.query('DELETE FROM treasures WHERE external_id = $1', [WORK_QID]);
  await pool.query('DELETE FROM experiences WHERE id = $1', [GHENT]);
}

/** The place, with each kind's membership as the test sets it: admitted or refused, passed by a curator. */
async function place(id: number, qid: string, name: string, memberships: [Source, Admission][]): Promise<void> {
  await pool.query(
    `INSERT INTO experiences (id, name, location)
     VALUES ($1, $2, ST_SetSRID(ST_MakePoint(-4.11975, 43.376944), 4326))`,
    [id, name],
  );
  for (const [source, admission] of memberships) {
    await pool.query(
      `INSERT INTO source_records
         (experience_id, kind_id, source_id, external_id, admission, curation_state, published_at)
       VALUES ($1, $2, $3, $4, $5, 'verified', NOW())`,
      [id, source.kind_id, source.id, qid, admission],
    );
    logs[source.id] ??= (await pool.query<{ id: number }>(
      `INSERT INTO experience_sync_logs (source_id, status, started_at, mode)
       VALUES ($1, 'running', NOW(), 'live') RETURNING id`, [source.id],
    )).rows[0].id;
  }
}

const pointers = async (id: number) => Object.fromEntries((await pool.query<{ source_id: number; pointer: number | null }>(
  'SELECT source_id, pending_change_sync_log_id AS pointer FROM source_records WHERE experience_id = $1', [id],
)).rows.map(row => [row.source_id, row.pointer]));

const asked = (delta: ContentsDelta) => delta.changed.flatMap(entry => entry.fields.filter(f => f.held).map(f => f.field));

/** The work at the museum as each kind's run placed it, seen by readers: published by a curator where it arrived held. */
async function ghent(kinds: [Source, Admission][]): Promise<void> {
  await place(GHENT, GHENT_QID, 'Museum of Fine Arts Ghent', kinds);
  for (const [source] of kinds) await works(source, WORK);
  await pool.query("UPDATE treasures SET curation_state = 'verified' WHERE external_id = $1 AND curation_state = 'pending'", [WORK_QID]);
  await pool.query("UPDATE experience_treasures SET curation_state = 'verified' WHERE experience_id = $1 AND curation_state = 'pending'", [GHENT]);
}

const works = (source: Source, work: ProcessedContent) => upsertVenueTreasures(
  GHENT, [work], { fetched: new Map(), stored: new Map() },
  { syncLogId: logs[source.id], withdrawalSkippedReason: 'a fixture of one work', sourceId: source.id }, [],
);

const year = async () => (await pool.query<{ made_year: number }>(
  'SELECT made_year FROM treasures WHERE external_id = $1', [WORK_QID],
)).rows[0].made_year;

beforeEach(async () => {
  await clear();
  sources = {
    archaeology: await sourceNamed('Archaeology'),
    artMuseums: await sourceNamed('Art Museums'),
  };
});

afterAll(async () => {
  await clear();
  await pool.end();
});

describe("a work's change on a refused membership (#2393)", () => {
  it('is asked by nobody, and kept as the work holds it, where no kind offers the museum', async () => {
    // The museum as the dev catalogue holds it: Art Museums alone, refused.
    await ghent([[sources.artMuseums, 'refused']]);

    const outcome = await works(sources.artMuseums, { ...WORK, made: { year: 1515, month: null, day: null, span: null, circa: false } });

    expect(asked(outcome)).toEqual([]);
    expect(await year()).toBe(1510);
    expect(await pointers(GHENT)).toEqual({ [sources.artMuseums.id]: null });
  });

  it('is asked by the kind that placed the work, where another kind offers the museum', async () => {
    const { artMuseums, archaeology } = sources;
    await ghent([[artMuseums, 'refused'], [archaeology, 'admitted']]);

    const outcome = await works(artMuseums, { ...WORK, made: { year: 1515, month: null, day: null, span: null, circa: false } });

    expect(asked(outcome)).toEqual(['made']);
    expect(await year()).toBe(1510);
    expect(await pointers(GHENT)).toEqual({ [artMuseums.id]: logs[artMuseums.id], [archaeology.id]: null });
  });
});

describe("a range that adds a last date to a work's one date (ADR-0306 decision 9)", () => {
  const one = (made: number) => ({ year: made, month: null, day: null, span: null, circa: false });
  const RANGED: ProcessedContent = { ...WORK, made: { ...one(1510), until: one(1516) } };
  const lastYear = async () => (await pool.query<{ made_until_year: number | null }>(
    'SELECT made_until_year FROM treasures WHERE external_id = $1', [WORK_QID],
  )).rows[0].made_until_year;

  it('is written on a work readers see with nobody asked, filed as passed, and the next run files nothing', async () => {
    const { artMuseums } = sources;
    await ghent([[artMuseums, 'admitted']]);

    const outcome = await works(artMuseums, RANGED);

    expect(outcome.changed.flatMap(entry => entry.fields)).toMatchObject([
      { field: 'made', new: RANGED.made, held: false, curatedConflict: false, passedTheGate: 'first-date' },
    ]);
    expect(await lastYear()).toBe(1516);
    expect(await pointers(GHENT)).toEqual({ [artMuseums.id]: null });
    expect((await works(artMuseums, RANGED)).changed).toEqual([]);
  });

  it("is asked where a curator once answered the work's date on a card", async () => {
    const { artMuseums } = sources;
    await ghent([[artMuseums, 'admitted']]);
    await pool.query(
      `INSERT INTO experience_held_decisions (experience_id, treasure_id, field, answer, value)
       SELECT $1, id, 'made', 'refused', $3::jsonb FROM treasures WHERE external_id = $2`,
      [GHENT, WORK_QID, JSON.stringify(RANGED.made)],
    );

    expect(asked(await works(artMuseums, RANGED))).toEqual(['made']);
    expect(await lastYear()).toBeNull();
  });
});
