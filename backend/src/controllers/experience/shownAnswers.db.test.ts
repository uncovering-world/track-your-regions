import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { insertChange, type SpecField } from '../../testSupport/changes.js';

// The outline read is asked for, not run: it is asked for where an answer moved the place.
vi.mock('../../services/sync/osm/outlinesAfterCommit.js', () => ({ readOutlinesAfterCommit: vi.fn() }));
vi.mock('../../services/sync/pairingAfterCommit.js', () => ({ pairAfterCommit: vi.fn(async () => undefined) }));

import { lockExperience } from '../../db/experienceWriter.js';
import { pool } from '../../db/index.js';
import { readOutlinesAfterCommit } from '../../services/sync/osm/outlinesAfterCommit.js';
import { acceptSourceUnderLock } from './acceptSourceController.js';
import { answerAdmissionUnderLock } from './lifecycleController.js';
import { publishUnderLock } from './publishController.js';
import { chooseViewsUnderLock } from './viewChoiceController.js';
import { moveViewChoices, type ViewChoice } from './viewChoices.js';

/**
 * A curator's answer stands over the order of a place's sources (ADR-0287
 * decisions 3 and 5), and the place's outline is read again where the answer moved it,
 * executed against PostgreSQL. The fixture is Cologne Cathedral, as the World
 * Heritage list and Places of worship read it, 210 m apart; the order shows
 * the list's name and subtitle and the worship record's coordinate.
 */

const [COLOGNE, OTHER] = [93701, 93702];
const PLACES = [COLOGNE, OTHER];
const CURATOR = '00000000-0000-4000-8000-000000093701';
const [LISTED, WORSHIPPED] = [6.9583, 6.9613];
const outlinesRead = vi.mocked(readOutlinesAfterCommit);

let curatorId = 0;
let list = 0;
let worship = 0;
const logs: number[] = [];

async function record(source: string, externalId: string, name: string, subtitle: string | null, lon: number, state: 'auto' | 'pending'): Promise<number> {
  return (await pool.query<{ id: number }>(
    `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at,
                                 reported_name, accepted_name, reported_subtitle, accepted_subtitle, reported_location, accepted_location)
     SELECT $1, s.kind_id, s.id, $2, $3::text, CASE WHEN $3::text = 'auto' THEN NOW() END, $4, $4, $5, $5, p.at, p.at
       FROM experience_sources s, ST_SetSRID(ST_MakePoint($6, 50.9413), 4326) AS p(at) WHERE s.name = $7 RETURNING id`,
    [COLOGNE, externalId, state, name, subtitle, lon, source],
  )).rows[0].id;
}

/** The two records, Places of worship's as `state` says. */
async function seed(state: 'auto' | 'pending'): Promise<void> {
  list = await record('UNESCO World Heritage Sites', String(COLOGNE), 'Cologne Cathedral', 'Gothic cathedral on the Rhine', LISTED, 'auto');
  worship = await record('Places of worship', `Q${COLOGNE}001`, 'Kölner Dom', 'Roman Catholic cathedral', WORSHIPPED, state);
}

const shown = async () => (await pool.query<{ name: string; subtitle: string | null; lon: number }>(
  'SELECT name, subtitle, ST_X(location) AS lon FROM experiences WHERE id = $1', [COLOGNE],
)).rows[0];

const set = (assignment: string, id: number) => pool.query(`UPDATE source_records SET ${assignment} WHERE id = $1`, [id]);

async function choose(...choices: ViewChoice[]) {
  const sources = (await pool.query<{ id: number }>(
    'SELECT DISTINCT source_id AS id FROM source_records WHERE experience_id = $1', [COLOGNE],
  )).rows.map(row => row.id);
  const { result, refusal } = await chooseViewsUnderLock(COLOGNE, curatorId, null, choices, sources);
  expect(refusal).toBeUndefined();
  return result!;
}

const choices = async (id: number) => (await pool.query<{ field: string; chosen: number | null }>(
  'SELECT field, chosen_membership_id AS chosen FROM experience_view_choices WHERE experience_id = $1 ORDER BY field', [id],
)).rows;

/** The curator claims `fields`, and the Places of worship run files `proposed` beside them. */
async function conflict(claims: string[], proposed: Array<Pick<SpecField, 'field' | 'old' | 'new'>>): Promise<number> {
  await pool.query('UPDATE experiences SET curated_fields = $2 WHERE id = $1', [COLOGNE, claims]);
  const log = (await pool.query<{ id: number }>(
    `INSERT INTO experience_sync_logs (source_id, status, completed_at)
     SELECT source_id, 'success', NOW() FROM source_records WHERE id = $1 RETURNING id`, [worship],
  )).rows[0].id;
  logs.push(log);
  await insertChange(pool, {
    syncLogId: log, experienceId: COLOGNE, externalId: `Q${COLOGNE}001`, changeType: 'conflict',
    fields: proposed.map(field => ({ ...field, significance: 'major', curatedConflict: true })),
  });
  return log;
}

async function clear(): Promise<void> {
  await pool.query('DELETE FROM experience_curation_log WHERE experience_id = ANY($1::int[])', [PLACES]);
  await pool.query('DELETE FROM experiences WHERE id = ANY($1::int[])', [PLACES]);
  await pool.query('DELETE FROM experience_sync_logs WHERE id = ANY($1::int[])', [logs.splice(0)]);
  await pool.query('DELETE FROM users WHERE uuid = $1', [CURATOR]);
}

beforeEach(async () => {
  await clear();
  outlinesRead.mockClear();
  curatorId = (await pool.query<{ id: number }>(
    `INSERT INTO users (uuid, display_name, role) VALUES ($1, 'A curator', 'curator') RETURNING id`, [CURATOR],
  )).rows[0].id;
  await pool.query(
    `INSERT INTO experiences (id, name, location)
     SELECT id, 'Cologne Cathedral', ST_SetSRID(ST_MakePoint($2, 50.9413), 4326) FROM unnest($1::int[]) AS id`, [PLACES, LISTED],
  );
});

afterAll(async () => {
  await clear();
  await pool.end();
});

describe('keeping what readers see', () => {
  /** The place shows a name no source gives, and the curator keeps it. */
  async function keepTheDom(): Promise<void> {
    await seed('auto');
    await pool.query(`UPDATE experiences SET name = 'The Dom' WHERE id = $1`, [COLOGNE]);
    await choose({ field: 'name', membershipId: null });
  }

  it('holds the value no source gives while the sources say what they said, until the answer goes', async () => {
    await keepTheDom();
    expect((await shown()).name).toBe('The Dom');
    // Another field read anew, and a name that waits for a curator, answer nothing.
    await set("reported_subtitle = 'Seat of the archbishop', accepted_subtitle = 'Seat of the archbishop', reported_name = 'Cathedral of Cologne'", list);
    expect(await shown()).toEqual({ name: 'The Dom', subtitle: 'Seat of the archbishop', lon: WORSHIPPED });

    await pool.query('DELETE FROM experience_view_choices WHERE experience_id = $1', [COLOGNE]);
    expect((await shown()).name).toBe('Cologne Cathedral');
  });

  it('holds until one of the sources gives another name, which readers then see', async () => {
    await keepTheDom();
    await set("reported_name = 'Cathedral of Cologne', accepted_name = 'Cathedral of Cologne'", list);
    expect((await shown()).name).toBe('Cathedral of Cologne');
  });

  it('is not what a choice becomes when the record it chose is deleted', async () => {
    await seed('auto');
    await choose({ field: 'name', membershipId: worship });
    expect((await shown()).name).toBe('Kölner Dom');
    await pool.query('DELETE FROM source_records WHERE id = $1', [worship]);
    expect(await choices(COLOGNE)).toEqual([{ field: 'name', chosen: null }]);
    expect((await shown()).name).toBe('Cologne Cathedral');
  });

  it("stays with its place on a merge, which a choice of a source's record leaves with the record", async () => {
    await keepTheDom();
    await choose({ field: 'subtitle', membershipId: worship });
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const [from, to] = [await lockExperience(client, COLOGNE), await lockExperience(client, OTHER)];
      expect(await moveViewChoices(client, from!.lock, to!.lock)).toHaveLength(1);
      await client.query('COMMIT');
    } finally {
      client.release();
    }
    expect(await choices(COLOGNE)).toEqual([{ field: 'name', chosen: null }]);
    expect(await choices(OTHER)).toEqual([{ field: 'subtitle', chosen: worship }]);
  });
});

describe('choosing a source', () => {
  it('reads the outline again where the choice moves the place, and only then', async () => {
    await seed('auto');
    await choose({ field: 'name', membershipId: worship });
    expect(outlinesRead).not.toHaveBeenCalled();
    // 210 m is no question, so the list's point is moved off to be one.
    await set('reported_location = ST_SetSRID(ST_MakePoint(6.9683, 50.9413), 4326)', list);
    await choose({ field: 'location', membershipId: list });
    expect((await shown()).lon).toBeCloseTo(6.9683, 6);
    expect(outlinesRead).toHaveBeenCalledTimes(1);
  });

  it('holds the value of a record that waits for a curator, which gives it once it is published', async () => {
    await seed('pending');
    expect((await choose({ field: 'name', membershipId: worship })).changed).toEqual(['name']);
    expect((await shown()).name).toBe('Kölner Dom');
    await set("accepted_name = 'Cathedral of Cologne'", list);
    expect((await shown()).name).toBe('Kölner Dom');

    await set("curation_state = 'verified', published_at = NOW()", worship);
    await set("accepted_name = 'Hohe Domkirche'", worship);
    expect((await shown()).name).toBe('Hohe Domkirche');
  });

  it('keeps nothing once the record it chose is another place\'s', async () => {
    await seed('pending');
    await choose({ field: 'name', membershipId: worship });
    await set(`experience_id = ${OTHER}`, worship);
    expect((await shown()).name).toBe('Cologne Cathedral');
  });

  it('gives way to the order once the record it chose is refused', async () => {
    await seed('pending');
    await choose({ field: 'name', membershipId: worship });
    await set("admission = 'refused', admission_code = 'curator'", worship);
    expect((await shown()).name).toBe('Cologne Cathedral');
  });
});

describe("taking a source's value over a curator's own", () => {
  it('shows the value taken, whatever the order, as the choice of that source', async () => {
    await seed('auto');
    await pool.query(`UPDATE experiences SET name = 'The Dom', curated_fields = '{name}' WHERE id = $1`, [COLOGNE]);
    const log = await conflict(['name'], [{ field: 'name', old: 'The Dom', new: 'Kölner Dom' }]);
    const { result } = await acceptSourceUnderLock(COLOGNE, curatorId, null, 'all', log);
    expect(result?.applied).toEqual(['name']);
    expect((await shown()).name).toBe('Kölner Dom');
    expect(await choices(COLOGNE)).toEqual([{ field: 'name', chosen: worship }]);
    await set("accepted_name = 'Cathedral of Cologne'", list);
    expect((await shown()).name).toBe('Kölner Dom');
    expect(outlinesRead).not.toHaveBeenCalled();
  });

  it('leaves a field empty where that is what was taken, though another source fills it', async () => {
    await seed('auto');
    await set('reported_subtitle = NULL, accepted_subtitle = NULL', worship);
    await pool.query(`UPDATE experiences SET subtitle = 'Our cathedral', curated_fields = '{subtitle}' WHERE id = $1`, [COLOGNE]);
    const log = await conflict(['subtitle'], [{ field: 'subtitle', old: 'Our cathedral', new: null }]);
    await acceptSourceUnderLock(COLOGNE, curatorId, null, 'all', log);
    expect((await shown()).subtitle).toBeNull();
    await set("accepted_name = 'Cathedral of Cologne'", list);
    expect((await shown()).subtitle).toBeNull();
    // The source fills it again: nobody would be asked, so the field is not kept empty for good.
    await set("reported_subtitle = 'Metropolitan cathedral', accepted_subtitle = 'Metropolitan cathedral'", worship);
    expect((await shown()).subtitle).not.toBeNull();
  });

  it('reads the outline again at the coordinate taken', async () => {
    await seed('auto');
    await pool.query(
      `UPDATE experiences SET location = ST_SetSRID(ST_MakePoint(6.95, 50.9413), 4326), curated_fields = '{location}' WHERE id = $1`, [COLOGNE],
    );
    const log = await conflict(['location'], [{ field: 'location', old: { lon: 6.95, lat: 50.9413 }, new: { lon: WORSHIPPED, lat: 50.9413 } }]);
    await acceptSourceUnderLock(COLOGNE, curatorId, null, 'all', log);
    expect((await shown()).lon).toBe(WORSHIPPED);
    expect(outlinesRead).toHaveBeenCalledTimes(1);
  });
});

describe('an answer about a record', () => {
  it('reads the outline again where publishing an arrival moves the place', async () => {
    await seed('pending');
    expect((await shown()).lon).toBe(LISTED);
    expect((await publishUnderLock(COLOGNE, curatorId, null, { membershipId: worship })).refusal).toBeUndefined();
    expect((await shown()).lon).toBe(WORSHIPPED);
    expect(outlinesRead).toHaveBeenCalledTimes(1);
  });

  it('saves nothing and answers as a failed write where the place cannot be placed (#3351)', async () => {
    await seed('pending');
    // Region 93711 is a leaf over Cologne whose rows the database refuses.
    await pool.query(`INSERT INTO world_views (id, name, is_default) VALUES (93710, 'Shown answers fixture', false)`);
    await pool.query(
      `INSERT INTO regions (id, world_view_id, name, is_leaf, geom)
       VALUES (93711, 93710, 'Cologne', true, ST_Multi(ST_MakeEnvelope(6.5, 50.5, 7.5, 51.5, 4326)))`,
    );
    await pool.query('ALTER TABLE experience_regions ADD CONSTRAINT shown_fixture_refuses CHECK (region_id <> 93711) NOT VALID');
    try {
      await expect(publishUnderLock(COLOGNE, curatorId, null, { membershipId: worship })).rejects.toThrow(/shown_fixture_refuses/);
    } finally {
      await pool.query('ALTER TABLE experience_regions DROP CONSTRAINT shown_fixture_refuses');
      await pool.query('DELETE FROM regions WHERE world_view_id = 93710');
      await pool.query('DELETE FROM world_views WHERE id = 93710');
    }
    expect((await shown()).lon).toBe(LISTED);
    const { rows } = await pool.query('SELECT curation_state FROM source_records WHERE id = $1', [worship]);
    expect(rows).toEqual([{ curation_state: 'pending' }]);
    expect(outlinesRead).not.toHaveBeenCalled();
  });

  it('reads no outline where the arrival brings no coordinate', async () => {
    await seed('pending');
    await set('reported_location = NULL, accepted_location = NULL', worship);
    expect((await publishUnderLock(COLOGNE, curatorId, null, { membershipId: worship })).refusal).toBeUndefined();
    expect((await shown()).lon).toBe(LISTED);
    expect(outlinesRead).not.toHaveBeenCalled();
  });

  it('reads the outline again where a kind put back moves the place', async () => {
    await seed('auto');
    await set("admission = 'refused', admission_code = 'no-class'", worship);
    expect((await shown()).lon).toBe(LISTED);
    const { refusal } = await answerAdmissionUnderLock(COLOGNE, curatorId, null, { decision: 'override', membershipId: worship });
    expect(refusal).toBeUndefined();
    expect((await shown()).lon).toBe(WORSHIPPED);
    expect(outlinesRead).toHaveBeenCalledTimes(1);
  });
});
