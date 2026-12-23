import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { PLACE_RUINED, PLACE_SECULAR } from '@tyr/shared/lifetime';
import { inTransaction, pool } from '../../db/index.js';
import { lockExperience } from '../../db/experienceWriter.js';
import { CURATOR_SOURCE_ID } from '../../db/membership.js';
import { conditionsOf, writePlacePeriods, type SourcedDate, type SourcedPeriod } from '../../db/placePeriodsWriter.js';
import { Refusal } from '../../middleware/errorHandler.js';
import type { DatedFactChange } from '../../types/index.js';
import { changeDatedFact } from './datedFactsController.js';

/**
 * A curator's word on a place's conditions, against PostgreSQL: the endpoint
 * (`dated-facts`, #3353) the Dates section's Ruins (#3135, ADR-0267) and Not in worship (#3254,
 * ADR-0274) rows write through. The Kaiser-Wilhelm-Gedächtniskirche in
 * Berlin has stood in ruins since 22 November 1943; the Old Synagogue in
 * Kraków has not been in worship since 1958, and a museum never was. What
 * the writer refuses is `db/ruins.db.test.ts`'s and
 * `db/notInWorship.db.test.ts`'s.
 */

const PLACE = 9896;
const CURATOR = '00000000-0000-4000-8000-000000009896';

let curator = 0;

const on = (year: number): SourcedDate => ({ year, month: null, day: null, span: null, circa: false, property: null, statement: null });
const period = (from: SourcedDate | null, until: SourcedDate | null, ending: SourcedPeriod['ending'] = null): SourcedPeriod =>
  ({ from, ended: until !== null, until, ending, what: null });
const day = (year: number) => ({ year, month: null, day: null });
const caller = () => ({ id: curator, role: 'admin' }) as Express.User;
const change = (body: DatedFactChange) => changeDatedFact({ params: { id: PLACE }, caller: caller(), body });
/** A period as the curator sends it, ended where it has a last day. */
const said = (from: number, until: number | null) => ({ from: day(from), ended: until !== null, until: until === null ? null : day(until) });
/** A held period as the read gives it to the form. */
const shown = ({ from, ended, until }: SourcedPeriod) => ({ from, ended, until });
const add = (from: number, until: number | null) => change({ act: 'add', fact: 'ruined', period: said(from, until), reasonCode: 'place-history' });

async function clear(): Promise<void> {
  await pool.query('DELETE FROM experiences WHERE id = $1', [PLACE]);
  await pool.query('DELETE FROM users WHERE uuid = $1', [CURATOR]);
}

/** The fixture place, standing as `stood` says: a place of worship, or a place of the kind `source` fills. */
async function seed(name: string, stood: SourcedPeriod[], source = 'Places of worship'): Promise<void> {
  await pool.query(
    `INSERT INTO experiences (id, name, location) VALUES ($1, $2, ST_SetSRID(ST_MakePoint(13.335, 52.5048), 4326))`,
    [PLACE, `${name} (conditions fixture)`],
  );
  await pool.query(
    `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at)
     SELECT $1, s.kind_id, s.id, 'Q9896001', 'auto', NOW() FROM experience_sources s WHERE s.name = $2`,
    [PLACE, source],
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
      'A ruin that has not ended would come before another. End the earlier one first, or choose other dates'));
    expect(await conditionsOf(pool, PLACE, PLACE_RUINED)).toHaveLength(1);
    // A curator who swaps the two years is told so, not that the dates overlap.
    await expect(add(1930, 1920)).rejects.toSatisfy(refusedWith('That ruin ends before it starts. Choose other dates'));
    expect(await conditionsOf(pool, PLACE, PLACE_RUINED)).toHaveLength(1);
  });

  it('refuses a stale word on a ruin another curator has changed', async () => {
    await add(1943, null);
    const [{ period: seen }] = await conditionsOf(pool, PLACE, PLACE_RUINED);
    await change({
      act: 'change', fact: 'ruined', seen: shown(seen), period: { ...said(1943, null), from: { year: 1943, month: 11, day: 22 } }, reasonCode: 'place-history',
    });
    await expect(change({ act: 'remove', fact: 'ruined', seen: shown(seen), reasonCode: 'never-ruined' })).rejects.toSatisfy((error) => error instanceof Refusal && error.statusCode === 409);
    expect(await conditionsOf(pool, PLACE, PLACE_RUINED)).toMatchObject([{ period: { from: { year: 1943, month: 11, day: 22 } } }]);
  });
});

describe('the Not in worship row of the Old Synagogue in Kraków', () => {
  beforeEach(async () => {
    await seed('Old Synagogue, Kraków', [period(on(1407), null)]);
  });

  it('adds a span as the curator\'s, logged as a change of worship and kept off the ruins', async () => {
    await change({ act: 'add', fact: 'secular', period: said(1958, null), reasonCode: 'own-website' });
    expect(await conditionsOf(pool, PLACE, PLACE_SECULAR)).toMatchObject([{ sourceId: CURATOR_SOURCE_ID, period: { from: { year: 1958 }, ended: false } }]);
    expect(await conditionsOf(pool, PLACE, PLACE_RUINED)).toEqual([]);
    const { rows } = await pool.query<{ action: string; reason_code: string; details: Record<string, unknown> }>(
      'SELECT action, reason_code, details FROM experience_curation_log WHERE experience_id = $1', [PLACE],
    );
    expect(rows).toMatchObject([{ action: 'worship_changed', reason_code: 'own-website', details: { act: 'add', from: { year: 1958 }, until: null } }]);
  });

  it('dates it in its own words, and takes it off when services are held', async () => {
    await change({ act: 'add', fact: 'secular', period: said(1958, null), reasonCode: 'place-history' });
    await expect(change({ act: 'add', fact: 'secular', period: said(1960, 1970), reasonCode: 'place-history' })).rejects.toSatisfy(
      (error) => error instanceof Refusal && error.body.error
        === 'A span not in worship that has not ended would come before another. End the earlier one first, or choose other dates');
    const [{ period: seen }] = await conditionsOf(pool, PLACE, PLACE_SECULAR);
    await change({ act: 'remove', fact: 'secular', seen: shown(seen), reasonCode: 'services-held' });
    expect(await conditionsOf(pool, PLACE, PLACE_SECULAR)).toEqual([]);
  });
});

describe('the Not in worship row of a museum that never held services', () => {
  beforeEach(async () => {
    // The Czartoryski Museum in Kraków: in Art Museums, in no kind of worship.
    await seed('Czartoryski Museum', [period(on(1801), null)], 'Art Museums');
  });

  it('refuses a span with what a curator can do, and writes nothing', async () => {
    await expect(change({ act: 'add', fact: 'secular', period: said(1958, null), reasonCode: 'place-history' })).rejects.toSatisfy((error) => error instanceof Refusal && error.statusCode === 409
      && error.body.error === 'Only a place in Places of worship can be not in worship. Nothing was saved. Add the place to Places of worship first');
    expect(await conditionsOf(pool, PLACE, PLACE_SECULAR)).toEqual([]);
    const { rows } = await pool.query('SELECT 1 FROM experience_curation_log WHERE experience_id = $1', [PLACE]);
    expect(rows).toEqual([]);
  });
});
