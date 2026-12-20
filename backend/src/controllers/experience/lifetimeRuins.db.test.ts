import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { PLACE_RUINED } from '@tyr/shared/lifetime';
import { inTransaction, pool } from '../../db/index.js';
import { claimedSql } from '../../db/claims.js';
import { lockExperience } from '../../db/experienceWriter.js';
import { CURATOR_SOURCE_ID } from '../../db/membership.js';
import {
  refuseRecordPeriods, conditionsOf, writeConditions, type SourcedDate, type SourcedPeriod,
} from '../../db/placePeriodsWriter.js';
import { answerHeldPeriodUnderLock } from './heldPeriods.js';
import { writeLifetime, type LifetimeView } from '../../services/sync/lifetimeWrites.js';

/**
 * A place's ruins a run reads, through the gate (#3135, ADR-0267 decision 4),
 * against PostgreSQL, since what the run writes is read from the place's
 * lists, its claim and the questions together under the lock.
 *
 * St. Nicholas Church in Hamburg stands from 1195 and in ruins since 1943:
 * the run fills the ruin in, and a curator who takes it off keeps it off, the
 * run asking once. The Colossus of Rhodes, which its item says was destroyed
 * in 226 BC beside a ruins tag, is asked, and the curator's "It stands, in
 * ruins since 226 BC" writes the ruin from its end. Ids and items are the
 * fixture's own.
 */

const ST_NICHOLAS = 9486;
const COLOSSUS = 9487;
const PLACES = [ST_NICHOLAS, COLOSSUS];
const USER_UUID = '00000000-0000-4000-8000-000000009486';

let userId = 0;
let runSource = 0;

const year = (y: number): SourcedDate => ({ year: y, month: null, day: null, span: null, circa: false, property: null, statement: null });
const open = (from: SourcedDate | null): SourcedPeriod => ({ from, ended: false, until: null, ending: null, what: null });
const ended = (from: SourcedDate | null, until: SourcedDate | null, ending: SourcedPeriod['ending'] = null): SourcedPeriod =>
  ({ from, ended: true, until, ending, what: null });

const recordOf = async (id: number) => (await pool.query<{ id: number; kindId: number }>(
  'SELECT id, kind_id AS "kindId" FROM source_records WHERE experience_id = $1 AND source_id = $2', [id, runSource],
)).rows[0];

/** The Places of worship run reads the place's item, through the gate on a place readers see. */
async function runReads(id: number, view: LifetimeView) {
  const record = await recordOf(id);
  return inTransaction(async (client) => {
    const locked = await lockExperience(client, id);
    return writeLifetime(client, locked!.lock, record, view, { sourceId: runSource, gated: true, held: true });
  });
}

/** St. Nicholas as its item and its ruins tag read: standing from 1195, in ruins since 1943, or no remains told. */
const NICHOLAS_READ: LifetimeView = { place: { stood: [open(year(1195))], ruined: [open(year(1943))] } };
const NO_REMAINS: LifetimeView = { place: { stood: [open(year(1195))], ruined: [] } };

/** The place's ruins: from which year, open or not, and whose word. */
async function ruins(id: number) {
  return (await conditionsOf(pool, id, PLACE_RUINED)).map(({ period, sourceId }) => ({ from: period.from?.year ?? null, ended: period.ended, sourceId }));
}

/** When the run's view of the place's ruins waits for a curator on the review page: the day it was asked, or null. */
async function ruinAsked(id: number): Promise<string | null> {
  const { rows } = await pool.query<{ asked_at: Date }>(
    `SELECT q.asked_at FROM record_period_questions q JOIN source_records s ON s.id = q.record_id
      WHERE s.experience_id = $1 AND q.says = 'ruined' AND NOT q.of_membership AND q.asked_at IS NOT NULL AND q.refused_at IS NULL`, [id]);
  return rows[0]?.asked_at.toISOString() ?? null;
}

type Lock = NonNullable<Awaited<ReturnType<typeof lockExperience>>>['lock'];
type Client = Parameters<Parameters<typeof inTransaction>[0]>[0];

/** A curator's write under the place's lock, in one transaction. */
const asCurator = (id: number, write: (client: Client, lock: Lock) => Promise<unknown>) => inTransaction(async (client) => {
  const locked = await lockExperience(client, id);
  await write(client, locked!.lock);
});
/** A curator's own list of the place's ruins, the empty one taking them off. */
const curatorRuins = (id: number, list: SourcedPeriod[]) =>
  asCurator(id, (client, lock) => writeConditions(client, lock, PLACE_RUINED, list, { sourceId: CURATOR_SOURCE_ID, decidedBy: userId }));

async function clear(): Promise<void> {
  await pool.query('DELETE FROM experience_curation_log WHERE experience_id = ANY($1::int[])', [PLACES]);
  await pool.query('DELETE FROM experiences WHERE id = ANY($1::int[])', [PLACES]);
  await pool.query('DELETE FROM users WHERE uuid = $1', [USER_UUID]);
}

beforeEach(async () => {
  await clear();
  let kindId: number;
  ({ id: runSource, kind_id: kindId } = (await pool.query<{ id: number; kind_id: number }>(
    "SELECT id, kind_id FROM experience_sources WHERE name = 'Places of worship'",
  )).rows[0]);
  userId = (await pool.query<{ id: number }>(
    `INSERT INTO users (uuid, display_name, role) VALUES ($1, 'A curator', 'admin') RETURNING id`, [USER_UUID],
  )).rows[0].id;
  for (const [id, name, lon, lat] of [
    [ST_NICHOLAS, 'St. Nicholas Church, Hamburg', 9.9906, 53.5474],
    [COLOSSUS, 'Colossus of Rhodes', 28.2278, 36.4511],
  ] as const) {
    await pool.query('INSERT INTO experiences (id, name, location) VALUES ($1, $2, ST_SetSRID(ST_MakePoint($3, $4), 4326))', [id, name, lon, lat]);
    await pool.query(
      `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at)
       VALUES ($1, $2, $3, $4, 'auto', NOW())`,
      [id, kindId, runSource, `Q${id}001`],
    );
  }
});

afterAll(async () => {
  await clear();
  await pool.end();
});

describe('the ruins a run reads (#3135, ADR-0267 decision 4)', () => {
  it('fills in the ruin it reads, asking nothing, and keeps it on a run that reads the same', async () => {
    await runReads(ST_NICHOLAS, NICHOLAS_READ);
    await runReads(ST_NICHOLAS, NICHOLAS_READ);
    expect(await ruins(ST_NICHOLAS)).toEqual([{ from: 1943, ended: false, sourceId: runSource }]);
    expect(await ruinAsked(ST_NICHOLAS)).toBeNull();
  });

  it('keeps the place\'s ruins where the run read no remains, since only the map could tell and no layer was read', async () => {
    await runReads(ST_NICHOLAS, NICHOLAS_READ);
    await runReads(ST_NICHOLAS, { place: { stood: [open(year(1195))] } });
    expect(await ruins(ST_NICHOLAS)).toEqual([{ from: 1943, ended: false, sourceId: runSource }]);
    expect(await ruinAsked(ST_NICHOLAS)).toBeNull();
  });

  it('asks before it takes off a ruin it wrote and no longer reads', async () => {
    await runReads(ST_NICHOLAS, NICHOLAS_READ);
    await runReads(ST_NICHOLAS, NO_REMAINS);
    expect(await ruins(ST_NICHOLAS)).toEqual([{ from: 1943, ended: false, sourceId: runSource }]);
    expect(await ruinAsked(ST_NICHOLAS)).not.toBeNull();
  });

  it('writes no ruin the place\'s standing cannot hold: one from before it stood', async () => {
    const decision = await runReads(ST_NICHOLAS, { place: { stood: [open(year(1195))], ruined: [open(year(1100))] } });
    expect(decision.write).not.toHaveProperty('ruined');
    expect(decision.asked).not.toContainEqual(expect.objectContaining({ says: 'ruined' }));
    expect(await ruins(ST_NICHOLAS)).toEqual([]);
  });

  it('closes no gap in the standing with a ruin a run writes, which only a curator\'s word does', async () => {
    await runReads(ST_NICHOLAS, { place: { stood: [ended(year(1195), year(1943), 'destroyed'), open(year(2000))] } });
    const overTheGap = [ended(year(1943), year(2000))];
    const written = await inTransaction(async (client) => {
      const locked = await lockExperience(client, ST_NICHOLAS);
      return writeConditions(client, locked!.lock, PLACE_RUINED, overTheGap, { sourceId: runSource, decidedBy: null });
    });
    expect(written).toHaveProperty('fault');
    expect(await ruins(ST_NICHOLAS)).toEqual([]);
  });

  it('keeps a ruin a curator took off: the run asks once, and the curator\'s no stays', async () => {
    await runReads(ST_NICHOLAS, NICHOLAS_READ);
    await curatorRuins(ST_NICHOLAS, []);
    const { rows: [claim] } = await pool.query<{ claimed: boolean }>(
      `SELECT ${claimedSql('e', 'ruined')} AS claimed FROM experiences e WHERE e.id = $1`, [ST_NICHOLAS],
    );
    expect(claim.claimed).toBe(true);

    await runReads(ST_NICHOLAS, NICHOLAS_READ);
    expect(await ruins(ST_NICHOLAS)).toEqual([]);
    expect(await ruinAsked(ST_NICHOLAS)).not.toBeNull();

    const record = await recordOf(ST_NICHOLAS);
    await asCurator(ST_NICHOLAS, (client, lock) => refuseRecordPeriods(client, lock, { recordId: record.id, ofMembership: false, says: 'ruined' }, userId));
    await runReads(ST_NICHOLAS, NICHOLAS_READ);
    expect(await ruins(ST_NICHOLAS)).toEqual([]);
    expect(await ruinAsked(ST_NICHOLAS)).toBeNull();
    // A run that reads no layer between keeps the record's view, so the no still stands when the tag is read again.
    await runReads(ST_NICHOLAS, { place: { stood: [open(year(1195))] } });
    await runReads(ST_NICHOLAS, NICHOLAS_READ);
    expect(await ruinAsked(ST_NICHOLAS)).toBeNull();
  });

  it('writes the source\'s ruins a curator said yes to as the place\'s, decided by the curator', async () => {
    await curatorRuins(ST_NICHOLAS, []);
    await runReads(ST_NICHOLAS, NICHOLAS_READ);
    const askedAt = await ruinAsked(ST_NICHOLAS);
    const record = await recordOf(ST_NICHOLAS);
    const answered = await answerHeldPeriodUnderLock(ST_NICHOLAS, userId, null, {
      recordId: record.id, ofMembership: false, says: 'ruined', answer: 'yes', reasonCode: 'place-history', expected: { askedAt: askedAt! },
    });
    expect(answered.result).toMatchObject({ experienceId: ST_NICHOLAS, gone: false });
    expect(await ruins(ST_NICHOLAS)).toEqual([{ from: 1943, ended: false, sourceId: runSource }]);
    const { rows: [list] } = await pool.query<{ decided_by: number | null }>(
      "SELECT decided_by FROM place_periods WHERE experience_id = $1 AND kind_id IS NULL AND says = 'ruined'", [ST_NICHOLAS],
    );
    expect(list.decided_by).toBe(userId);
    expect(await ruinAsked(ST_NICHOLAS)).toBeNull();
  });
});

describe('an end asked beside a ruin, answered "It stands, in ruins since" (#3135)', () => {
  beforeEach(async () => {
    // The run first read it standing from 284 BC, before its item said what ended it.
    await runReads(COLOSSUS, { place: { stood: [open(year(-284))] } });
    await runReads(COLOSSUS, { place: {}, asked: [ended(year(-284), year(-226), 'destroyed')] });
  });

  const answer = async (inRuinsSince: boolean) => {
    const record = await recordOf(COLOSSUS);
    const { rows: [question] } = await pool.query<{ asked_at: Date }>(
      "SELECT asked_at FROM record_period_questions WHERE record_id = $1 AND says = 'stood' AND NOT of_membership", [record.id],
    );
    return answerHeldPeriodUnderLock(COLOSSUS, userId, null, {
      recordId: record.id, ofMembership: false, says: 'stood', answer: 'no', reasonCode: 'place-history',
      ...(inRuinsSince ? { inRuinsSince: true } : {}), expected: { askedAt: question.asked_at.toISOString() },
    });
  };

  it('keeps the place standing and writes its ruin from the source\'s end, as the curator\'s', async () => {
    expect(await answer(true)).toEqual({ result: { experienceId: COLOSSUS, gone: false, ruinWritten: true } });
    expect(await ruins(COLOSSUS)).toEqual([{ from: -226, ended: false, sourceId: CURATOR_SOURCE_ID }]);
  });

  it('writes no ruin on a plain "it stands"', async () => {
    expect(await answer(false)).toEqual({ result: { experienceId: COLOSSUS, gone: false, ruinWritten: null } });
    expect(await ruins(COLOSSUS)).toEqual([]);
  });
});
