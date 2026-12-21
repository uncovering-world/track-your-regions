import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { PLACE_SECULAR } from '@tyr/shared/lifetime';
import { inTransaction, pool } from '../../db/index.js';
import { claimedSql } from '../../db/claims.js';
import { lockExperience } from '../../db/experienceWriter.js';
import { CURATOR_SOURCE_ID } from '../../db/membership.js';
import {
  conditionsOf, recordListOf, refuseRecordPeriods, writeConditions, writePlacePeriods, writeRecordPeriods, type SourcedDate, type SourcedPeriod,
} from '../../db/placePeriodsWriter.js';
import { answerHeldPeriodUnderLock, queryHeldPeriods } from './heldPeriods.js';
import { writeLifetime, type LifetimeView } from '../../services/sync/lifetimeWrites.js';

/**
 * A place of worship's spans not in worship a run reads, through the gate
 * (#3254, ADR-0274 decision 3), against PostgreSQL, since what the run writes
 * is read from the place's lists, its claim and the questions together under
 * the lock.
 *
 * The Old Synagogue in Kraków, a museum since 1958 by its dated class: the run
 * sets the span, and a curator who takes it off keeps it off, the run asking
 * once. I Gesuiti in Venice, a working church its item states a hospital since
 * 1154 by a use statement alone: the run asks it and sets nothing, and a
 * curator's yes writes it as the place's. Sainte-Chapelle, whose item holds a
 * *secularized church* and dates nothing: the run asks one period, open and
 * with no start, and sets nothing. Ids are the fixture's own.
 */

const OLD_SYNAGOGUE = 3254;
const GESUITI = 3255;
const SAINTE_CHAPELLE = 3256;
const PLACES = [OLD_SYNAGOGUE, GESUITI, SAINTE_CHAPELLE];
const USER_UUID = '00000000-0000-4000-8000-000000003254';

let userId = 0;
let runSource = 0;

const year = (y: number, property: string | null = null): SourcedDate =>
  ({ year: y, month: null, day: null, span: null, circa: false, property, statement: null });
const open = (from: SourcedDate | null): SourcedPeriod => ({ from, ended: false, until: null, ending: null, what: null });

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

/** The Old Synagogue as its item reads: standing from 1407, a museum since 1958 by its class. */
const KRAKOW_READ: LifetimeView = { place: { stood: [open(year(1407))], secular: [open(year(1958, 'P31'))] } };
/** I Gesuiti as its item reads: a hospital since 1154 by a use statement alone, which the run asks. */
const GESUITI_READ: LifetimeView = { place: { secular: [] }, secularAsked: [open(year(1154, 'P366'))] };
/** Sainte-Chapelle as its item reads: standing from 1248, and a class that holds today, *secularized church*, that dates nothing. */
const sainteRead = (classLabel: string): LifetimeView =>
  ({ place: { stood: [open(year(1248))], secular: [] }, secularAsked: [{ ...open(null), classLabel }] });

/** The place's spans not in worship: from which year, open or not, and whose word. */
async function spans(id: number) {
  return (await conditionsOf(pool, id, PLACE_SECULAR)).map(({ period, sourceId }) => ({ from: period.from?.year ?? null, ended: period.ended, sourceId }));
}

/** When the run's view of the place's spans waits for a curator on the review page: the day it was asked, or null. */
async function spanAsked(id: number): Promise<string | null> {
  const { rows } = await pool.query<{ asked_at: Date }>(
    `SELECT q.asked_at FROM record_period_questions q JOIN source_records s ON s.id = q.record_id
      WHERE s.experience_id = $1 AND q.says = 'secular' AND NOT q.of_membership AND q.asked_at IS NOT NULL AND q.refused_at IS NULL`, [id]);
  return rows[0]?.asked_at.toISOString() ?? null;
}

type Lock = NonNullable<Awaited<ReturnType<typeof lockExperience>>>['lock'];
type Client = Parameters<Parameters<typeof inTransaction>[0]>[0];

/** A curator's write under the place's lock, in one transaction. */
const asCurator = (id: number, write: (client: Client, lock: Lock) => Promise<unknown>) => inTransaction(async (client) => {
  const locked = await lockExperience(client, id);
  await write(client, locked!.lock);
});
/** A curator's own list of the place's spans not in worship, the empty one taking them off. */
const curatorSpans = (id: number, list: SourcedPeriod[]) =>
  asCurator(id, (client, lock) => writeConditions(client, lock, PLACE_SECULAR, list, { sourceId: CURATOR_SOURCE_ID, decidedBy: userId }));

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
    [OLD_SYNAGOGUE, 'Old Synagogue, Kraków', 19.9488, 50.0513],
    [GESUITI, 'I Gesuiti, Venice', 12.3402, 45.4434],
    [SAINTE_CHAPELLE, 'Sainte-Chapelle', 2.3450, 48.8554],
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

describe('the spans not in worship a run reads (#3254, ADR-0274 decision 3)', () => {
  it('sets the span a dated class states, asking nothing, and keeps it on a run that reads the same', async () => {
    await runReads(OLD_SYNAGOGUE, KRAKOW_READ);
    await runReads(OLD_SYNAGOGUE, KRAKOW_READ);
    expect(await spans(OLD_SYNAGOGUE)).toEqual([{ from: 1958, ended: false, sourceId: runSource }]);
    expect(await spanAsked(OLD_SYNAGOGUE)).toBeNull();
  });

  it('asks the span a use statement alone states, and sets none', async () => {
    const decision = await runReads(GESUITI, GESUITI_READ);
    expect(decision.write).not.toHaveProperty('secular');
    expect(await spans(GESUITI)).toEqual([]);
    expect(await spanAsked(GESUITI)).not.toBeNull();
  });

  it('writes the source\'s span a curator said yes to as the place\'s, decided by the curator', async () => {
    await runReads(GESUITI, GESUITI_READ);
    const askedAt = await spanAsked(GESUITI);
    const record = await recordOf(GESUITI);
    const answered = await answerHeldPeriodUnderLock(GESUITI, userId, null, {
      recordId: record.id, ofMembership: false, says: 'secular', answer: 'yes', reasonCode: 'place-history', expected: { askedAt: askedAt! },
    });
    expect(answered.result).toMatchObject({ experienceId: GESUITI, gone: false });
    expect(await spans(GESUITI)).toEqual([{ from: 1154, ended: false, sourceId: runSource }]);
    const { rows: [list] } = await pool.query<{ decided_by: number | null }>(
      "SELECT decided_by FROM place_periods WHERE experience_id = $1 AND kind_id IS NULL AND says = 'secular'", [GESUITI],
    );
    expect(list.decided_by).toBe(userId);
    expect(await spanAsked(GESUITI)).toBeNull();
    // A run that reads the same asks no more: the place's list is the curator's.
    await runReads(GESUITI, GESUITI_READ);
    expect(await spanAsked(GESUITI)).toBeNull();
  });

  it('keeps a curator\'s empty list against a run that reads the span: the run asks once, and the curator\'s no stays', async () => {
    await runReads(OLD_SYNAGOGUE, KRAKOW_READ);
    await curatorSpans(OLD_SYNAGOGUE, []);
    const { rows: [claim] } = await pool.query<{ claimed: boolean }>(
      `SELECT ${claimedSql('e', 'secular')} AS claimed FROM experiences e WHERE e.id = $1`, [OLD_SYNAGOGUE],
    );
    expect(claim.claimed).toBe(true);

    await runReads(OLD_SYNAGOGUE, KRAKOW_READ);
    expect(await spans(OLD_SYNAGOGUE)).toEqual([]);
    expect(await spanAsked(OLD_SYNAGOGUE)).not.toBeNull();

    const record = await recordOf(OLD_SYNAGOGUE);
    await asCurator(OLD_SYNAGOGUE, (client, lock) => refuseRecordPeriods(client, lock, { recordId: record.id, ofMembership: false, says: 'secular' }, userId));
    await runReads(OLD_SYNAGOGUE, KRAKOW_READ);
    expect(await spans(OLD_SYNAGOGUE)).toEqual([]);
    expect(await spanAsked(OLD_SYNAGOGUE)).toBeNull();
  });
});

describe('an undated sign a run reads (#3254, ADR-0274 decision 3)', () => {
  /** A curator's answer to the record's view of the place's spans, as the held-period card sends it. */
  const answer = async (id: number, body: { answer: 'yes' | 'no'; reasonCode: 'own-website' | 'place-history'; from?: { year: number; month: null; day: null } }) =>
    answerHeldPeriodUnderLock(id, userId, null, {
      recordId: (await recordOf(id)).id, ofMembership: false, says: 'secular', expected: { askedAt: (await spanAsked(id))! }, ...body,
    });

  it('asks the sign with the label it was read from, and sets nothing', async () => {
    const decision = await runReads(SAINTE_CHAPELLE, sainteRead('secularized church'));
    expect(decision.write).not.toHaveProperty('secular');
    expect(await spans(SAINTE_CHAPELLE)).toEqual([]);
    expect(await spanAsked(SAINTE_CHAPELLE)).not.toBeNull();
    const record = await recordOf(SAINTE_CHAPELLE);
    expect(await recordListOf(pool, { recordId: record.id, ofMembership: false, says: 'secular' }))
      .toEqual([{ ...open(null), classLabel: 'secularized church' }]);
    const cards = await queryHeldPeriods([SAINTE_CHAPELLE], { params: [userId], membershipSourceFilter: '', membershipScopeFilter: 'TRUE' });
    expect(cards.rows.map((row) => (row.held_period as { says: string; proposed: unknown[] })))
      .toEqual([expect.objectContaining({ says: 'secular', proposed: [expect.objectContaining({ from: null, classLabel: 'secularized church' })] })]);
  });

  it('refuses the sign on "Yes, services are held", and asks it no more, even under a label read anew', async () => {
    await runReads(SAINTE_CHAPELLE, sainteRead('secularized church'));
    expect((await answer(SAINTE_CHAPELLE, { answer: 'no', reasonCode: 'own-website' })).result).toMatchObject({ experienceId: SAINTE_CHAPELLE });
    expect(await spanAsked(SAINTE_CHAPELLE)).toBeNull();
    await runReads(SAINTE_CHAPELLE, sainteRead('secularized church'));
    await runReads(SAINTE_CHAPELLE, sainteRead('deconsecrated church'));
    expect(await spanAsked(SAINTE_CHAPELLE)).toBeNull();
    expect(await spans(SAINTE_CHAPELLE)).toEqual([]);
    const record = await recordOf(SAINTE_CHAPELLE);
    expect((await recordListOf(pool, { recordId: record.id, ofMembership: false, says: 'secular' }))[0].classLabel).toBe('deconsecrated church');
  });

  it('writes "No, not in worship" since the year the curator gives as the curator\'s', async () => {
    await runReads(SAINTE_CHAPELLE, sainteRead('secularized church'));
    const answered = await answer(SAINTE_CHAPELLE, { answer: 'yes', reasonCode: 'place-history', from: { year: 1803, month: null, day: null } });
    expect(answered.result).toMatchObject({ experienceId: SAINTE_CHAPELLE });
    expect(await spans(SAINTE_CHAPELLE)).toEqual([{ from: 1803, ended: false, sourceId: CURATOR_SOURCE_ID }]);
    expect(await spanAsked(SAINTE_CHAPELLE)).toBeNull();
  });

  it('refuses a label on any list but a span not in worship', async () => {
    const record = await recordOf(SAINTE_CHAPELLE);
    await expect(asCurator(SAINTE_CHAPELLE, (client, lock) => writeRecordPeriods(client, lock, record.id, { ruined: [{ ...open(null), classLabel: 'ruins' }] })))
      .rejects.toThrow(/only a span not in worship names what it was read from/);
  });
});

describe('a span not in worship is no use (#3254)', () => {
  it('refuses a use that says not in worship, on the place and on its record', async () => {
    const used: SourcedPeriod = { ...open(year(1958)), what: 'not-in-worship' };
    await expect(asCurator(OLD_SYNAGOGUE, (client, lock) => writePlacePeriods(client, lock, 'used', [used], { sourceId: CURATOR_SOURCE_ID, decidedBy: userId })))
      .rejects.toThrow(/place_periods_worship_no_use/);
    const record = await recordOf(OLD_SYNAGOGUE);
    await expect(asCurator(OLD_SYNAGOGUE, (client, lock) => writeRecordPeriods(client, lock, record.id, { used: [used] })))
      .rejects.toThrow(/record_periods_worship_no_use/);
  });
});
