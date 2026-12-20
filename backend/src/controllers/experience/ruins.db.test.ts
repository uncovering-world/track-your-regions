import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { PLACE_RUINED } from '@tyr/shared/lifetime';
import { inTransaction, pool } from '../../db/index.js';
import { lockExperience } from '../../db/experienceWriter.js';
import { CURATOR_SOURCE_ID } from '../../db/membership.js';
import { conditionsOf, writePlacePeriods, type SourcedDate, type SourcedPeriod } from '../../db/placePeriodsWriter.js';
import { Refusal } from '../../middleware/errorHandler.js';
import { changePlaceRuin } from './ruinsController.js';

/**
 * A curator's word on a place's ruins (#3135, ADR-0267), against PostgreSQL:
 * the endpoint the Dates section's Ruins row writes through. The
 * Kaiser-Wilhelm-Gedächtniskirche in Berlin has stood in ruins since
 * 22 November 1943. What the writer refuses is `db/ruins.db.test.ts`'s.
 */

const PLACE = 9896;
const CURATOR = '00000000-0000-4000-8000-000000009896';

let curator = 0;

const on = (year: number): SourcedDate => ({ year, month: null, day: null, span: null, circa: false, property: null, statement: null });
const period = (from: SourcedDate | null, until: SourcedDate | null, ending: SourcedPeriod['ending'] = null): SourcedPeriod =>
  ({ from, ended: until !== null, until, ending, what: null });
const day = (year: number) => ({ year, month: null, day: null });
const caller = () => ({ id: curator, role: 'admin' }) as Express.User;
const add = (from: number, until: number | null) => changePlaceRuin({
  params: { id: PLACE }, caller: caller(),
  body: { act: 'add', from: day(from), until: until === null ? null : day(until), reasonCode: 'place-history' },
});
const ids = async () => (await conditionsOf(pool, PLACE, PLACE_RUINED)).map((one) => one.id);

async function clear(): Promise<void> {
  await pool.query('DELETE FROM experiences WHERE id = $1', [PLACE]);
  await pool.query('DELETE FROM users WHERE uuid = $1', [CURATOR]);
}

/** The fixture place, a place of worship standing as `stood` says. */
async function seed(name: string, stood: SourcedPeriod[]): Promise<void> {
  await pool.query(
    `INSERT INTO experiences (id, name, location) VALUES ($1, $2, ST_SetSRID(ST_MakePoint(13.335, 52.5048), 4326))`,
    [PLACE, `${name} (ruins fixture)`],
  );
  await pool.query(
    `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at)
     SELECT $1, s.kind_id, s.id, 'Q9896001', 'auto', NOW() FROM experience_sources s WHERE s.name = 'Places of worship'`,
    [PLACE],
  );
  await inTransaction(async (client) => {
    const locked = await lockExperience(client, PLACE);
    await writePlacePeriods(client, locked!.lock, 'stood', stood, { sourceId: CURATOR_SOURCE_ID, decidedBy: curator });
  });
}

beforeEach(async () => {
  await clear();
  curator = (await pool.query<{ id: number }>(
    `INSERT INTO users (uuid, display_name, role) VALUES ($1, 'A curator', 'admin') RETURNING id`, [CURATOR],
  )).rows[0].id;
});

afterAll(async () => {
  await clear();
  await pool.end();
});

describe('the Ruins row of the Kaiser-Wilhelm-Gedächtniskirche', () => {
  beforeEach(async () => {
    await seed('Kaiser-Wilhelm-Gedächtniskirche', [period(on(1895), null)]);
  });

  it('adds an open ruin as the curator\'s, and names it in the place\'s history', async () => {
    await add(1943, null);
    expect(await conditionsOf(pool, PLACE, PLACE_RUINED)).toMatchObject([{ sourceId: CURATOR_SOURCE_ID, period: { from: { year: 1943 }, ended: false } }]);
    const { rows } = await pool.query<{ details: Record<string, unknown> }>(
      `SELECT details FROM experience_curation_log WHERE experience_id = $1 AND action = 'ruin_changed'`, [PLACE],
    );
    expect(rows).toMatchObject([{ details: { act: 'add', from: { year: 1943 }, until: null, bridged: false } }]);
  });

  it('refuses a ruin the writer refuses with what is wrong, and writes nothing', async () => {
    const refusedWith = (words: string) => (error: unknown) =>
      error instanceof Refusal && error.statusCode === 400 && error.body.error === words;
    await add(1943, null);
    await expect(add(1950, 1960)).rejects.toSatisfy(refusedWith(
      'A ruin that has not ended would come before another. End the earlier ruin first, or choose other dates'));
    expect(await conditionsOf(pool, PLACE, PLACE_RUINED)).toHaveLength(1);
    // A curator who swaps the two years is told so, not that the dates overlap.
    await expect(add(1930, 1920)).rejects.toSatisfy(refusedWith('That ruin ends before it starts. Choose other dates'));
    expect(await conditionsOf(pool, PLACE, PLACE_RUINED)).toHaveLength(1);
  });

  it('never hands a changed ruin\'s id to another, so a stale word is refused', async () => {
    await add(1943, null);
    const [first] = await ids();
    await changePlaceRuin({
      params: { id: PLACE }, caller: caller(),
      body: { act: 'change', ruinId: first, from: { year: 1943, month: 11, day: 22 }, until: null, reasonCode: 'place-history' },
    });
    await expect(changePlaceRuin({
      params: { id: PLACE }, caller: caller(), body: { act: 'remove', ruinId: first, reasonCode: 'never-ruined' },
    })).rejects.toSatisfy((error) => error instanceof Refusal && error.statusCode === 409);
    expect(await conditionsOf(pool, PLACE, PLACE_RUINED)).toMatchObject([{ period: { from: { year: 1943, month: 11, day: 22 } } }]);
  });
});
