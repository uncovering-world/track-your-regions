import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { writeCasts, type CastWrite } from '../../../db/castWriter.js';
import { inTransaction, pool } from '../../../db/index.js';
import { MEMBERSHIPS } from '../../../db/membership.js';
import { upsertExperienceRecord } from '../../sync/experienceUpsert.js';
import { readHeldWhole } from './whole.js';

/**
 * A sight in several places as the site offers it (#3908), against PostgreSQL: a bronze with a cast in the open, one
 * whose listing ended, and one at a museum, which is the museum's work (ADR-0355). The run's own writers make
 * the bronze and its casts.
 */

const ITEM = 'Q99390011';
const OPEN: CastWrite = { key: 'Q99390012$1', name: 'Calais', lon: 1.8536, lat: 50.9513 };
const LEFT: CastWrite = { key: 'Q99390013$1', name: 'Stanford University', lon: -122.1702, lat: 37.4329 };
const MUSEUM = 924303;
const MUSEUM_ITEM = 'Q99390014';

async function clear(): Promise<void> {
  await pool.query(
    `DELETE FROM experiences WHERE id = $1 OR id IN (SELECT experience_id FROM ${MEMBERSHIPS} WHERE external_id = ANY($2::text[]))`,
    [MUSEUM, [OPEN.key, LEFT.key, ITEM]]);
  await pool.query('DELETE FROM treasures WHERE external_id = $1', [ITEM]);
}

/** The bronze as one that no curator has passed yet. */
async function unread(work: number): Promise<void> {
  await pool.query(`DELETE FROM ${MEMBERSHIPS} WHERE external_id = $1`, [ITEM]);
  await pool.query(
    `INSERT INTO ${MEMBERSHIPS} (experience_id, kind_id, source_id, external_id, curation_state)
     SELECT $1, s.kind_id, s.id, $2, 'pending' FROM experience_sources s JOIN experience_kinds k ON k.id = s.kind_id WHERE k.name = 'Public art' ORDER BY s.id LIMIT 1`, [work, ITEM]);
}

describe('readHeldWhole', () => {
  let work = 0;
  let treasure = 0;

  beforeEach(async () => {
    await clear();
    const sourceId = (await pool.query<{ id: number }>(
      "SELECT s.id FROM experience_sources s JOIN experience_kinds k ON k.id = s.kind_id WHERE k.name = 'Public art' ORDER BY s.id LIMIT 1")).rows[0]!.id;
    work = (await upsertExperienceRecord({
      sourceId, externalId: ITEM, name: 'The Bronze', nameLocal: {}, subtitle: null, description: null,
      type: null, tags: [], lon: OPEN.lon, lat: OPEN.lat, imageUrl: null, metadata: {},
    })).experienceId;
    await writeCasts(work, [OPEN, LEFT], { sourceId, syncLogId: null });
    await pool.query(`UPDATE ${MEMBERSHIPS} SET curation_state = 'verified', published_at = NOW() WHERE external_id = ANY($1::text[])`, [[ITEM, OPEN.key]]);
    await pool.query(`UPDATE ${MEMBERSHIPS} SET missing_since = NOW() WHERE external_id = $1`, [LEFT.key]);
    await pool.query(`INSERT INTO experiences (id, name, location) VALUES ($1, 'The Museum', ST_SetSRID(ST_MakePoint(2.3158, 48.8553), 4326))`, [MUSEUM]);
    await pool.query(
      `INSERT INTO ${MEMBERSHIPS} (experience_id, kind_id, source_id, external_id, curation_state, published_at, reported_location)
       SELECT $1, s.kind_id, s.id, $2, 'auto', NOW(), ST_SetSRID(ST_MakePoint(2.3158, 48.8553), 4326)
         FROM experience_sources s JOIN experience_kinds k ON k.id = s.kind_id WHERE k.name = 'Art Museums' ORDER BY s.id LIMIT 1`, [MUSEUM, MUSEUM_ITEM]);
    treasure = (await pool.query<{ id: number }>(
      "INSERT INTO treasures (external_id, name, treasure_type, curation_state) VALUES ($1, 'The Bronze', 'sculpture', 'auto') RETURNING id", [ITEM])).rows[0]!.id;
    await pool.query("INSERT INTO experience_treasures (experience_id, treasure_id, curation_state) VALUES ($1, $2, 'auto')", [MUSEUM, treasure]);
  });
  afterAll(async () => {
    await clear();
    await pool.end();
  });

  it('gives the whole, each cast a visitor is offered with its item, and the museum that holds one', async () => {
    const { whole, parts } = await inTransaction((client) => readHeldWhole(client, [ITEM]));
    expect(whole).toEqual({ id: work, name: 'The Bronze', waiting: false });
    expect(parts.map((part) => [part.name, part.workId]).sort()).toEqual([['Calais', null], ['The Museum', treasure]]);
    expect(parts.find((part) => part.workId === null)).toMatchObject({ items: ['Q99390012'], point: { lat: OPEN.lat, lon: OPEN.lon } });
    expect(parts.find((part) => part.workId === treasure)?.items).toEqual([MUSEUM_ITEM]);
  });

  it('gives a sight no curator has passed as one that waits, with the casts it would show', async () => {
    await unread(work);
    const { whole, parts } = await inTransaction((client) => readHeldWhole(client, [ITEM]));
    expect(whole).toEqual({ id: work, name: 'The Bronze', waiting: true });
    expect(parts.filter((part) => part.workId === null).map((part) => part.name)).toEqual(['Calais']);
  });

  it('leaves a cast that no longer stands out of a sight that waits', async () => {
    await unread(work);
    await pool.query(
      `INSERT INTO place_periods (experience_id, says, ordinal, ended, source_id, decided_at)
       SELECT experience_id, 'stood', 1, true, source_id, NOW() FROM ${MEMBERSHIPS} WHERE external_id = $1`, [OPEN.key]);
    const { parts } = await inTransaction((client) => readHeldWhole(client, [ITEM]));
    expect(parts.filter((part) => part.workId === null)).toEqual([]);
  });

  it('gives nothing for an item a curator has said only refers to the sight', async () => {
    await pool.query("INSERT INTO place_identifier_verdicts (experience_id, scheme, value, verdict) VALUES ($1, 'wikidata', $2, 'refers')", [work, ITEM]);
    expect(await inTransaction((client) => readHeldWhole(client, [ITEM]))).toEqual({ whole: null, parts: [] });
  });

  it('gives a cast without the item a curator has said only refers to it', async () => {
    await pool.query(
      `INSERT INTO place_identifier_verdicts (experience_id, scheme, value, verdict)
       SELECT experience_id, 'wikidata', 'Q99390012', 'refers' FROM ${MEMBERSHIPS} WHERE external_id = $1`, [OPEN.key]);
    const { parts } = await inTransaction((client) => readHeldWhole(client, [ITEM]));
    expect(parts.find((part) => part.workId === null)).toMatchObject({ name: 'Calais', items: [] });
  });

  it('gives nothing for an item no sight of the site is filed under', async () => {
    expect(await inTransaction((client) => readHeldWhole(client, ['Q99390019']))).toEqual({ whole: null, parts: [] });
  });
});
