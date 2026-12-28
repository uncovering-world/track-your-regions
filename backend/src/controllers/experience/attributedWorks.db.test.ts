import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { pool } from '../../db/index.js';
import { insertChange } from '../../testSupport/changes.js';
import { upsertVenueTreasures } from '../../services/sync/museum/treasureWriter.js';
import type { ContentsDelta, ProcessedContent } from '../../services/sync/types.js';
import { editWorkBodySchema } from '../../types/workSchemas.js';
import { publishUnderLock } from './publishController.js';
import { editWork } from './workEditController.js';

/**
 * A work's makers held by attribution (#3377, ADR-0320), executed against
 * PostgreSQL: the table's own check, the run's unasked mark, a curator's
 * claimed list, and a held list published with its marks. The altarpiece is
 * made up after the Ghent Altarpiece, whose Hubert van Eyck is "presumably"; the
 * ids are the fixture's own, deleted before and after.
 */

const MUSEUM = 9540;
const WORK_QID = 'Q9540001';
const ADMIN_UUID = '00000000-0000-4000-8000-000000009540';
const JAN = 'Jan van Eyck';
const HUBERT = 'Hubert van Eyck';

const WORK: ProcessedContent = {
  externalId: WORK_QID, name: 'Altarpiece of the Fixture', treasureType: 'polyptych', artists: [JAN, HUBERT],
  made: null, imageUrl: null, sitelinksCount: 30,
};

let source: { id: number; kind_id: number };
let log = 0;
let adminId = 0;

async function clear(): Promise<void> {
  await pool.query('UPDATE source_records SET pending_change_sync_log_id = NULL WHERE experience_id = $1', [MUSEUM]);
  await pool.query('DELETE FROM experience_curation_log WHERE experience_id = $1', [MUSEUM]);
  if (log) await pool.query('DELETE FROM experience_sync_logs WHERE id = $1', [log]);
  await pool.query('DELETE FROM treasures WHERE external_id = $1', [WORK_QID]);
  await pool.query('DELETE FROM experiences WHERE id = $1', [MUSEUM]);
  await pool.query('DELETE FROM users WHERE uuid = $1', [ADMIN_UUID]);
}

/** One run of the gated Art Museums over the museum's one work. */
const run = (work: ProcessedContent): Promise<ContentsDelta> => upsertVenueTreasures(
  MUSEUM, [work], { fetched: new Map(), stored: new Map() },
  { syncLogId: log, withdrawalSkippedReason: 'a fixture of one work', sourceId: source.id }, [],
);

const stored = async () => (await pool.query<{ id: number; artists: string[]; attributed_artists: string[]; curated_fields: string[] }>(
  'SELECT id, artists, attributed_artists, curated_fields FROM treasures WHERE external_id = $1', [WORK_QID],
)).rows[0];
const makers = async () => {
  const { artists, attributed_artists } = await stored();
  return [artists, attributed_artists];
};

/** The run's change record of the museum, as the queue and publishing read it. */
const file = (delta: ContentsDelta) => insertChange(pool as never, {
  syncLogId: log, experienceId: MUSEUM, externalId: `Q${MUSEUM}`, contents: { treasures: delta },
});

const publish = () => publishUnderLock(MUSEUM, adminId, null, { fieldsOnly: true, expectedSyncLogId: log });

beforeEach(async () => {
  await clear();
  source = (await pool.query("SELECT id, kind_id FROM experience_sources WHERE name = 'Art Museums' AND requires_curation")).rows[0];
  adminId = (await pool.query("INSERT INTO users (uuid, display_name, role) VALUES ($1, 'An admin', 'admin') RETURNING id", [ADMIN_UUID])).rows[0].id;
  log = (await pool.query("INSERT INTO experience_sync_logs (source_id, status, started_at, mode) VALUES ($1, 'running', NOW(), 'live') RETURNING id", [source.id])).rows[0].id;
  await pool.query("INSERT INTO experiences (id, name, location) VALUES ($1, 'Fixture Cathedral', ST_SetSRID(ST_MakePoint(3.7272, 51.053), 4326))", [MUSEUM]);
  await pool.query(
    `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, admission, curation_state, published_at)
     VALUES ($1, $2, $3, $4, 'admitted', 'verified', NOW())`, [MUSEUM, source.kind_id, source.id, `Q${MUSEUM}`],
  );
  // The museum's one work, on show with both brothers certain.
  await run(WORK);
  await pool.query("UPDATE treasures SET curation_state = 'verified' WHERE external_id = $1 AND curation_state = 'pending'", [WORK_QID]);
  await pool.query("UPDATE experience_treasures SET curation_state = 'verified' WHERE experience_id = $1 AND curation_state = 'pending'", [MUSEUM]);
});

afterAll(async () => {
  await clear();
  await pool.end();
});

describe("a work's makers held by attribution (ADR-0320)", () => {
  it('are names of the work, which the table holds', async () => {
    const mark = (names: string[]) => pool.query('UPDATE treasures SET attributed_artists = $2 WHERE external_id = $1', [WORK_QID, names]);
    await expect(mark(['Petrus Christus'])).rejects.toMatchObject({ constraint: 'treasures_attributed_artists_named' });
    await mark([HUBERT]);
    expect(await makers()).toEqual([[JAN, HUBERT], [HUBERT]]);
  });

  it('are written on a work readers see with nobody asked, filed as passed, and the next run files nothing', async () => {
    // The source names the brothers in another order: the stored one stays.
    const read = { ...WORK, artists: [HUBERT, JAN], attributedArtists: [HUBERT] };
    const delta = await run(read);
    expect(delta.changed.flatMap((entry) => entry.fields)).toEqual([expect.objectContaining({
      field: 'artists', old: [JAN, HUBERT], new: [JAN, HUBERT], attributed: { old: [], new: [HUBERT] },
      held: false, curatedConflict: false, passedTheGate: 'maker-attribution',
    })]);
    expect(await makers()).toEqual([[JAN, HUBERT], [HUBERT]]);
    expect((await run(read)).changed).toEqual([]);
    // The doubt withdrawn goes the same way.
    expect((await run(WORK)).changed.flatMap((entry) => entry.fields)).toMatchObject([{ attributed: { old: [HUBERT], new: [] }, held: false }]);
    expect(await makers()).toEqual([[JAN, HUBERT], []]);
  });

  it("stay the curator's on a list they claimed", async () => {
    const { id } = await stored();
    await editWork({
      params: { id: MUSEUM, treasureId: id }, caller: { id: adminId, role: 'admin' } as Express.User,
      body: editWorkBodySchema.parse({ artists: [HUBERT, JAN], attributedArtists: [JAN] }),
    });
    expect(await stored()).toMatchObject({ artists: [HUBERT, JAN], attributed_artists: [JAN], curated_fields: ['artists'] });
    const { rows: [{ details }] } = await pool.query("SELECT details FROM experience_curation_log WHERE experience_id = $1 AND action = 'work_edited'", [MUSEUM]);
    expect(details.artists).toEqual({ old: [JAN, HUBERT], new: [HUBERT, JAN], attributed: { old: [], new: [JAN] }, pinned: { before: false, after: true } });

    expect((await run({ ...WORK, attributedArtists: [HUBERT] })).changed).toEqual([]);
    expect(await makers()).toEqual([[HUBERT, JAN], [JAN]]);
  });

  it('come with a held list of other makers, and publishing it writes them', async () => {
    const delta = await run({ ...WORK, artists: [JAN, 'Petrus  Christus'], attributedArtists: ['Petrus  Christus'] });
    expect(delta.changed.flatMap((entry) => entry.fields)).toMatchObject([
      { field: 'artists', new: [JAN, 'Petrus Christus'], attributed: { old: [], new: ['Petrus Christus'] }, held: true },
    ]);
    expect(await makers()).toEqual([[JAN, HUBERT], []]);
    await file(delta);
    expect((await publish()).refusal).toBeUndefined();
    expect(await makers()).toEqual([[JAN, 'Petrus Christus'], ['Petrus Christus']]);
  });

  it('are none on a held list filed before the marks, which still publishes', async () => {
    const delta = await run({ ...WORK, artists: [JAN], attributedArtists: [JAN] });
    const [entry] = delta.changed;
    await file({ ...delta, changed: [{ ...entry, fields: [{ ...entry.fields[0], attributed: undefined }] }] });
    expect((await publish()).refusal).toBeUndefined();
    expect(await makers()).toEqual([[JAN], []]);
  });

  it('do not reopen a list a curator already said no to', async () => {
    const { id } = await stored();
    await pool.query(
      `INSERT INTO experience_held_decisions (experience_id, treasure_id, field, answer, value) VALUES ($1, $2, 'artists', 'refused', $3::jsonb)`,
      [MUSEUM, id, JSON.stringify([JAN])],
    );
    await file(await run({ ...WORK, artists: [JAN], attributedArtists: [JAN] }));
    expect(await publish()).toMatchObject({ result: { appliedParts: [] } });
    expect(await makers()).toEqual([[JAN, HUBERT], []]);
  });
});
