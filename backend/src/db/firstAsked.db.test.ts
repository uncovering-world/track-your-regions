import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { pool } from './index.js';
import { firstAskedSql } from './changeFields.js';
import { insertChange, type SpecField } from '../testSupport/changes.js';

/**
 * A changeset records, per proposed value, the run that first proposed it
 * (ADR-0174, #2229): a field row's by stamp_field_first_asked(), a part's in
 * the contents by stamp_first_asked(), both on insert, executed against
 * PostgreSQL: the trigger reads the source's previous run for the place.
 *
 * The fixture is My Son Sanctuary as the Places of worship runs left it: a
 * Wikipedia article held since one run and proposed again by the next ones,
 * and a subtitle that stopped being proposed. Deleted before and after.
 */

const PLACE = 96231;
const logs: number[] = [];
let sourceId = 0;

async function run(): Promise<number> {
  const log = await pool.query<{ id: number }>(
    `INSERT INTO experience_sync_logs (source_id, status, completed_at) VALUES ($1, 'success', NOW()) RETURNING id`,
    [sourceId],
  );
  logs.push(log.rows[0].id);
  return log.rows[0].id;
}

const held = (field: string, value: unknown) => ({ field, old: null, new: value, held: true });

/** The change's date as the card reads it (`firstAskedSql`), and each field's own. */
async function datesOf(change: number): Promise<{ first: number | null; fields: Record<string, number | null> }> {
  const card = await pool.query<{ first: number | null }>(
    `SELECT ${firstAskedSql('ch', 'held')} AS first FROM experience_sync_changes ch WHERE ch.id = $1`, [change],
  );
  const fields = await pool.query<{ field: string; first: number | null }>(
    'SELECT field, first_asked_sync_log_id AS first FROM experience_sync_change_fields WHERE change_id = $1', [change],
  );
  return { first: card.rows[0].first, fields: Object.fromEntries(fields.rows.map(row => [row.field, row.first])) };
}

async function propose(runId: number, fields: SpecField[]) {
  return datesOf(await insertChange(pool, { syncLogId: runId, experienceId: PLACE, externalId: 'Q1056', changeType: 'held', fields }));
}

async function proposeContents(runId: number, contents: object) {
  const change = await insertChange(pool, { syncLogId: runId, experienceId: PLACE, externalId: 'Q1056', changeType: 'held', contents });
  const stored = await pool.query<{ contents: { locations: { changed: Array<{ fields: Array<{ firstAsked?: number }> }> } } }>(
    'SELECT contents FROM experience_sync_changes WHERE id = $1', [change],
  );
  return { ...await datesOf(change), part: stored.rows[0].contents.locations.changed[0].fields[0].firstAsked };
}

async function clear(): Promise<void> {
  await pool.query('DELETE FROM experiences WHERE id = $1', [PLACE]);
  if (logs.length > 0) await pool.query('DELETE FROM experience_sync_logs WHERE id = ANY($1::int[])', [logs]);
  logs.length = 0;
}

const ARTICLE = 'https://en.wikipedia.org/wiki/M%E1%BB%B9_S%C6%A1n';

beforeEach(async () => {
  await clear();
  const source = await pool.query<{ id: number }>(`SELECT id FROM experience_sources WHERE name = 'Places of worship'`);
  sourceId = source.rows[0].id;
  await pool.query(
    `INSERT INTO experiences (id, source_id, external_id, name, location)
     VALUES ($1, $2, 'Q1056', 'My Son Sanctuary', ST_SetSRID(ST_MakePoint(108.12, 15.76), 4326))`,
    [PLACE, sourceId],
  );
});

afterAll(async () => {
  await clear();
  await pool.end();
});

describe('the run that first asked', () => {
  it('keeps a value\'s first run while later runs propose it again, and a dropped field takes none with it', async () => {
    const first = await run();
    await propose(first, [held('metadata.wikipediaUrl', ARTICLE), held('subtitle', 'Cham temples')]);
    const second = await run();
    const again = await propose(second, [held('metadata.wikipediaUrl', ARTICLE)]);

    expect(again.fields).toEqual({ 'metadata.wikipediaUrl': first });
    expect(again.first).toBe(first);
  });

  it('starts a new date where a run proposes a different value, or a new field beside an old one', async () => {
    const first = await run();
    await propose(first, [held('metadata.wikipediaUrl', ARTICLE)]);
    const second = await run();
    const changed = await propose(second, [held('metadata.wikipediaUrl', `${ARTICLE}_sanctuary`)]);
    expect(changed.first).toBe(second);

    const third = await run();
    const added = await propose(third, [held('metadata.wikipediaUrl', `${ARTICLE}_sanctuary`), held('subtitle', 'Cham temples')]);
    // The newest question on the card is the subtitle, first asked now.
    expect(added.fields).toEqual({ 'metadata.wikipediaUrl': second, subtitle: third });
    expect(added.first).toBe(third);
  });

  it('keeps a part\'s date when the source renames the part', async () => {
    const part = (name: string) => ({
      locations: { changed: [{ item: { ref: 'Q600139', name }, fields: [held('coordinates', [108.12, 15.76])] }] },
    });
    const first = await run();
    await proposeContents(first, part('Group A'));
    const second = await run();
    const renamed = await proposeContents(second, part('Group A towers'));
    expect(renamed.part).toBe(first);
    expect(renamed.first).toBe(first);
  });

  it('leaves a row that holds nothing unstamped', async () => {
    const first = await run();
    const row = await propose(first, [{ field: 'name', old: 'a', new: 'b' }]);
    expect(row).toEqual({ first: null, fields: { name: null } });
  });
});
