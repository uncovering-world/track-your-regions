import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { PLACE_RUINED } from '@tyr/shared/lifetime';
import { inTransaction, pool } from '../../db/index.js';
import { lockExperience } from '../../db/experienceWriter.js';
import { CURATOR_SOURCE_ID } from '../../db/membership.js';
import {
  heldPeriodsOf, conditionsOf, setRecordAsked, writePlacePeriods, writeRecordPeriods, writeConditions, type SourcedDate, type SourcedPeriod,
} from '../../db/placePeriodsWriter.js';
import { answerHeldPeriodUnderLock } from './heldPeriods.js';
import { placeTimeOf, placeTimeSql } from './placeTime.js';

/**
 * A source's long gap answered *Yes, its ruin stood* (#3135, ADR-0267),
 * against PostgreSQL. The Odeon of Herodes Atticus was built in 161, sacked
 * in 267 and restored in 1953; a source that states those two periods leaves
 * a gap of 1,686 years, and its ruin stood all that time, which its card
 * then says. Where the place's own dates do not take the ruin, the no is
 * saved and none is written. What the writer refuses is
 * `db/ruins.db.test.ts`'s.
 */

const PLACE = 9898;
const CURATOR = '00000000-0000-4000-8000-000000009898';

let curator = 0;

const on = (year: number): SourcedDate => ({ year, month: null, day: null, span: null, circa: false, property: null, statement: null });
const period = (from: SourcedDate | null, until: SourcedDate | null, ending: SourcedPeriod['ending'] = null): SourcedPeriod =>
  ({ from, ended: until !== null, until, ending, what: null });
const standing = async () => (await heldPeriodsOf(pool, PLACE)).stood?.periods ?? [];

async function clear(): Promise<void> {
  await pool.query('DELETE FROM experiences WHERE id = $1', [PLACE]);
  await pool.query('DELETE FROM users WHERE uuid = $1', [CURATOR]);
}

/** The source's view of the Odeon, asked: two periods with the long gap between. */
async function asked(
  stood: SourcedPeriod[] = [period(on(161), on(267), 'destroyed'), period(on(1953), null)],
): Promise<{ recordId: number; askedAt: string }> {
  const { rows: [record] } = await pool.query<{ id: number }>('SELECT id FROM source_records WHERE experience_id = $1', [PLACE]);
  await inTransaction(async (client) => {
    const locked = await lockExperience(client, PLACE);
    await writeRecordPeriods(client, locked!.lock, record.id, { stood });
    await setRecordAsked(client, locked!.lock, { recordId: record.id, ofMembership: false, says: 'stood' }, true);
  });
  const { rows: [question] } = await pool.query<{ asked_at: Date }>(
    `SELECT asked_at FROM record_period_questions WHERE record_id = $1 AND says = 'stood' AND NOT of_membership`, [record.id],
  );
  return { recordId: record.id, askedAt: question.asked_at.toISOString() };
}

const ruinStood = ({ recordId, askedAt }: { recordId: number; askedAt: string }) => answerHeldPeriodUnderLock(PLACE, curator, null, {
  recordId, ofMembership: false, says: 'stood', answer: 'no', ruinStood: true, reasonCode: 'place-history', expected: { askedAt },
});

beforeEach(async () => {
  await clear();
  curator = (await pool.query<{ id: number }>(
    `INSERT INTO users (uuid, display_name, role) VALUES ($1, 'A curator', 'admin') RETURNING id`, [CURATOR],
  )).rows[0].id;
  await pool.query(
    `INSERT INTO experiences (id, name, location) VALUES ($1, 'Odeon of Herodes Atticus (gap ruins fixture)', ST_SetSRID(ST_MakePoint(23.7246, 37.9707), 4326))`,
    [PLACE],
  );
  await pool.query(
    `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at)
     SELECT $1, s.kind_id, s.id, 'Q9898001', 'auto', NOW() FROM experience_sources s WHERE s.name = 'Archaeology'`,
    [PLACE],
  );
  await inTransaction(async (client) => {
    const locked = await lockExperience(client, PLACE);
    await writePlacePeriods(client, locked!.lock, 'stood', [period(on(161), null)], { sourceId: CURATOR_SOURCE_ID, decidedBy: curator });
  });
});

afterAll(async () => {
  await clear();
  await pool.end();
});

describe('a gap a source states, answered "Yes, its ruin stood"', () => {
  it('keeps the place standing and writes the ruin over the gap, as the curator\'s', async () => {
    expect(await ruinStood(await asked())).toEqual({ result: { experienceId: PLACE, gone: false, ruinWritten: true } });
    expect(await standing()).toMatchObject([{ from: { year: 161 }, ended: false }]);
    expect(await conditionsOf(pool, PLACE, PLACE_RUINED)).toMatchObject([
      { sourceId: CURATOR_SOURCE_ID, period: { from: { year: 267 }, ended: true, until: { year: 1953 } } },
    ]);
  });

  it('writes the ruin over the gap the card asked, the first, and over no later one', async () => {
    const twoGaps = [period(on(161), on(267), 'destroyed'), period(on(600), on(700), 'destroyed'), period(on(1953), null)];
    expect(await ruinStood(await asked(twoGaps))).toMatchObject({ result: { ruinWritten: true } });
    expect(await conditionsOf(pool, PLACE, PLACE_RUINED)).toMatchObject([{ period: { from: { year: 267 }, ended: true, until: { year: 600 } } }]);
  });

  it('gives its card the ruin, which the dates line says', async () => {
    await ruinStood(await asked());
    const { rows } = await pool.query<{ time: Parameters<typeof placeTimeOf>[0] }>(
      `SELECT ${placeTimeSql('e')} AS time FROM experiences e WHERE e.id = $1`, [PLACE],
    );
    expect(placeTimeOf(rows[0].time).ruined).toMatchObject([{ from: { year: 267 }, ended: true, until: { year: 1953 } }]);
  });

  it('saves the no and writes no ruin where the place\'s own standing begins only in 1953, and says so', async () => {
    await inTransaction(async (client) => {
      const locked = await lockExperience(client, PLACE);
      await writePlacePeriods(client, locked!.lock, 'stood', [period(on(1953), null)], { sourceId: CURATOR_SOURCE_ID, decidedBy: curator });
    });
    const question = await asked();
    const answered = await ruinStood(question);
    expect(answered).toEqual({ result: { experienceId: PLACE, gone: false, ruinWritten: false } });
    expect(await conditionsOf(pool, PLACE, PLACE_RUINED)).toEqual([]);
    expect(await standing()).toMatchObject([{ from: { year: 1953 }, ended: false }]);
    // The no is saved: the question is no longer asked.
    expect((await ruinStood(question)).refusal).toMatchObject({ status: 409 });
  });

  it('saves the no beside a ruin the place holds already over the gap, writing no second one', async () => {
    await inTransaction(async (client) => {
      const locked = await lockExperience(client, PLACE);
      await writeConditions(client, locked!.lock, PLACE_RUINED, [period(on(300), on(1000))], { sourceId: CURATOR_SOURCE_ID, decidedBy: curator });
    });
    expect(await ruinStood(await asked())).toMatchObject({ result: { ruinWritten: false } });
    expect(await conditionsOf(pool, PLACE, PLACE_RUINED)).toMatchObject([{ period: { from: { year: 300 }, until: { year: 1000 } } }]);
  });
});
