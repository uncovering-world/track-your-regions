import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { inTransaction, pool } from '../../db/index.js';
import { lockExperience } from '../../db/experienceWriter.js';
import { writePlacePeriods, type SourcedDate, type SourcedPeriod } from '../../db/placePeriodsWriter.js';
import { CURATOR_SOURCE_ID, placeNoLongerSql, placeShownSql } from '../../db/membership.js';
import { TODAY } from '../../db/readDays.js';
import { noLongerMarkSql } from './noLongerSection.js';
import { placeTimeOf, placeTimeSql } from './placeTime.js';
import { writeLifetime, type LifetimeGate } from '../../services/sync/lifetimeWrites.js';
import { flagMissingExperiences } from '../../services/sync/missingDetection.js';
import { answerStandingUnderLock } from './standingController.js';
import { changeDatedFact } from './datedFactsController.js';
import { datedFactChangeBodySchema } from '../../types/index.js';
import { setListed } from '../../testSupport/listings.js';

/**
 * A place's state is its standing periods (ADR-0217 decision 5, ADR-0225
 * slice B2), executed against PostgreSQL, since what stands today is derived
 * by triggers only the database runs.
 *
 * The Kakhovka Dam, which its run says stood from 1956, is judged lost by a
 * curator after it was breached in June 2023, and the verdict taken back;
 * Nelson's Pillar in Dublin, which stood from 1809 until 1966, is read as gone
 * by its run alone; the Jeddah Tower, whose opening is still ahead, stands
 * nowhere today and is not gone. Ids and items are the fixture's own.
 */

const KAKHOVKA = 9461;
const NELSON = 9462;
const JEDDAH = 9463;
const PLACES = [KAKHOVKA, NELSON, JEDDAH];
const USER_UUID = '00000000-0000-4000-8000-000000009461';

let userId = 0;
let kindId = 0;
/** The run's source, Bridges & engineering marvels, looked up by name. */
let runSource = 0;

const year = (y: number): SourcedDate => ({ year: y, month: null, day: null, span: null, circa: false, property: 'P571', statement: null });
const open = (from: SourcedDate): SourcedPeriod => ({ from, ended: false, until: null, ending: null, what: null });

interface Standing {
  gone: boolean;
  stands: boolean;
  recordStands: boolean;
}

async function standing(id: number): Promise<Standing> {
  const { rows } = await pool.query<Standing>(
    `SELECT e.gone, e.stands_today AS stands, m.stands_today AS "recordStands"
       FROM experiences e JOIN source_records m ON m.experience_id = e.id AND m.kind_id IS NOT NULL
      WHERE e.id = $1`, [id]);
  return rows[0];
}

async function periods(id: number) {
  const { rows } = await pool.query<{
    from_year: number | null; ended: boolean; until_year: number | null; source_id: number; decided_by: number | null; decided: boolean;
  }>(
    `SELECT from_year, ended, until_year, source_id, decided_by, decided_at IS NOT NULL AS decided
       FROM place_periods WHERE experience_id = $1 AND kind_id IS NULL ORDER BY ordinal`, [id]);
  return rows;
}

/** A read of the place by its run, through the gate the run writes its periods by. */
async function runReads(id: number, stood: SourcedPeriod[], gate: Partial<LifetimeGate> = {}): Promise<void> {
  await inTransaction(async (client) => {
    const locked = await lockExperience(client, id);
    const record = await client.query<{ id: number; kindId: number }>(
      'SELECT id, kind_id AS "kindId" FROM source_records WHERE experience_id = $1 AND source_id = $2', [id, runSource],
    );
    await writeLifetime(client, locked!.lock, record.rows[0], { place: { stood } }, {
      sourceId: runSource, gated: true, held: true, ...gate,
    });
  });
}

/** The run's view of a place's standing, written as the run writes it. */
async function runSays(id: number, stood: SourcedPeriod[]): Promise<void> {
  await inTransaction(async (client) => {
    const locked = await lockExperience(client, id);
    await writePlacePeriods(client, locked!.lock, 'stood', stood, { sourceId: runSource, decidedBy: null });
  });
}

/** A curator's *It still stands* in the Dates section, on a place that ended on no known day. */
const stands = (id: number, from: SourcedDate | null) => changeDatedFact({
  params: { id }, caller: { id: userId, role: 'admin' } as Express.User,
  body: datedFactChangeBodySchema.parse({
    act: 'change', fact: 'stood', seen: { from, ended: true, until: null }, period: { ended: false, until: null }, reasonCode: 'never-gone',
  }),
});

async function clear(): Promise<void> {
  await pool.query('DELETE FROM experience_curation_log WHERE experience_id = ANY($1::int[])', [PLACES]);
  await pool.query('DELETE FROM experiences WHERE id = ANY($1::int[])', [PLACES]);
  await pool.query('DELETE FROM users WHERE uuid = $1', [USER_UUID]);
}

beforeEach(async () => {
  await clear();
  ({ id: runSource, kind_id: kindId } = (await pool.query<{ id: number; kind_id: number }>(
    "SELECT id, kind_id FROM experience_sources WHERE name = 'Bridges & engineering marvels'",
  )).rows[0]);
  userId = (await pool.query<{ id: number }>(
    `INSERT INTO users (uuid, display_name, role) VALUES ($1, 'A curator', 'admin') RETURNING id`, [USER_UUID],
  )).rows[0].id;
  for (const [id, name, lon, lat] of [
    [KAKHOVKA, 'Kakhovka Dam', 33.3700, 46.7781],
    [NELSON, "Nelson's Pillar", -6.2603, 53.3498],
    [JEDDAH, 'Jeddah Tower', 39.1047, 21.7339],
  ] as const) {
    await pool.query(
      `INSERT INTO experiences (id, name, location)
       VALUES ($1, $2, ST_SetSRID(ST_MakePoint($3, $4), 4326))`,
      [id, name, lon, lat],
    );
    await pool.query(
      `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at)
       VALUES ($1, $2, $3, $4, 'auto', NOW())`,
      [id, kindId, runSource, `Q${id}0001`],
    );
  }
});

afterAll(async () => {
  await clear();
  await pool.end();
});

describe("a curator's lost is the end of the place's standing (#2584, #2649)", () => {

  it('closes the run\'s open period as the curator\'s, and the place stands nowhere', async () => {
    await runSays(KAKHOVKA, [open(year(1956))]);
    expect(await standing(KAKHOVKA)).toEqual({ gone: false, stands: true, recordStands: true });

    const outcome = await answerStandingUnderLock(KAKHOVKA, userId, null, {
      reasonCode: 'missing-from-rule', note: 'Breached on 6 June 2023', expected: { gone: false },
    });

    expect(outcome.refusal).toBeUndefined();
    expect(outcome.result).toEqual({ experienceId: KAKHOVKA, gone: true });
    expect(await standing(KAKHOVKA)).toEqual({ gone: true, stands: false, recordStands: false });
    // The start the run read is kept; the end's date is not known, so none is written.
    expect(await periods(KAKHOVKA)).toEqual([
      { from_year: 1956, ended: true, until_year: null, source_id: CURATOR_SOURCE_ID, decided_by: userId, decided: true },
    ]);
    // The note and the reason live in the curation log, the place keeps neither.
    const log = await pool.query<{ action: string; note: string; reason: string }>(
      `SELECT action, details->>'note' AS note, reason_code AS reason
         FROM experience_curation_log WHERE experience_id = $1`, [KAKHOVKA]);
    expect(log.rows).toEqual([{ action: 'marked_lost', note: 'Breached on 6 June 2023', reason: 'missing-from-rule' }]);
  });

  it('opens it again when the verdict is taken back, still the curator\'s', async () => {
    await runSays(KAKHOVKA, [open(year(1956))]);
    await answerStandingUnderLock(KAKHOVKA, userId, null, { reasonCode: 'missing-from-rule', expected: { gone: false } });

    expect(await stands(KAKHOVKA, year(1956))).toEqual({ experienceId: KAKHOVKA });

    expect(await standing(KAKHOVKA)).toEqual({ gone: false, stands: true, recordStands: true });
    expect(await periods(KAKHOVKA)).toEqual([
      { from_year: 1956, ended: false, until_year: null, source_id: CURATOR_SOURCE_ID, decided_by: userId, decided: true },
    ]);
    const log = await pool.query<{ action: string }>(
      'SELECT action FROM experience_curation_log WHERE experience_id = $1 ORDER BY id', [KAKHOVKA]);
    expect(log.rows.map(row => row.action)).toEqual(['marked_lost', 'state_restored']);
  });

  it('gives a place with no periods one that ended, and taking it back leaves one open, the curator\'s', async () => {
    await answerStandingUnderLock(KAKHOVKA, userId, null, { reasonCode: 'missing-from-rule', expected: { gone: false } });
    expect(await periods(KAKHOVKA)).toEqual([
      { from_year: null, ended: true, until_year: null, source_id: CURATOR_SOURCE_ID, decided_by: userId, decided: true },
    ]);
    expect(await standing(KAKHOVKA)).toMatchObject({ gone: true, stands: false });

    await stands(KAKHOVKA, null);
    expect(await periods(KAKHOVKA)).toEqual([
      { from_year: null, ended: false, until_year: null, source_id: CURATOR_SOURCE_ID, decided_by: userId, decided: true },
    ]);
    expect(await standing(KAKHOVKA)).toMatchObject({ gone: false, stands: true });
  });

  it('keeps a take-back over the next run where the run read the place gone with no start', async () => {
    // An item that states a demolition and no inception: one period that ended, its dates not known,
    // written with the arrival on a place no reader sees yet.
    const goneUndated: SourcedPeriod = { from: null, ended: true, until: null, ending: null, what: null };
    await runReads(KAKHOVKA, [goneUndated], { held: false });
    expect(await standing(KAKHOVKA)).toMatchObject({ gone: true, stands: false });

    await stands(KAKHOVKA, null);
    // A trusted source would write its view over a list of none: the curator's open period is what it keeps.
    await runReads(KAKHOVKA, [goneUndated], { gated: false });

    expect(await standing(KAKHOVKA)).toEqual({ gone: false, stands: true, recordStands: true });
    expect(await periods(KAKHOVKA)).toEqual([
      { from_year: null, ended: false, until_year: null, source_id: CURATOR_SOURCE_ID, decided_by: userId, decided: true },
    ]);
  });

  it('refuses an answer drawn before someone else judged it', async () => {
    await answerStandingUnderLock(KAKHOVKA, userId, null, { reasonCode: 'missing-from-rule', expected: { gone: false } });

    const late = await answerStandingUnderLock(KAKHOVKA, userId, null, { reasonCode: 'missing-from-rule', expected: { gone: false } });

    expect(late.refusal).toMatchObject({ status: 409, gone: true });
  });
});

describe('a place its run reads as gone (#2584)', () => {
  it("is gone without a verdict: Nelson's Pillar, 1809 to 1966", async () => {
    await runSays(NELSON, [{ from: year(1809), ended: true, until: { ...year(1966), property: 'P576' }, ending: 'destroyed', what: null }]);

    expect(await standing(NELSON)).toEqual({ gone: true, stands: false, recordStands: false });
  });

  it('is in its kind\'s section, marked by how and when it ended; a place yet to open is in none (ADR-0217 d7)', async () => {
    await runSays(NELSON, [{ from: year(1809), ended: true, until: { ...year(1966), property: 'P576' }, ending: 'destroyed', what: null }]);
    await runSays(JEDDAH, [open(year(2028))]);

    const { rows } = await pool.query<{ id: number; shown: boolean; in_section: boolean; mark: unknown }>(
      `SELECT e.id, ${placeShownSql('e', TODAY)} AS shown, ${placeNoLongerSql('e', TODAY)} AS in_section,
              (SELECT ${noLongerMarkSql('m', 'e', TODAY)} FROM source_records m WHERE m.experience_id = e.id AND m.kind_id IS NOT NULL) AS mark
         FROM experiences e WHERE e.id = ANY($1::int[]) ORDER BY e.id`, [[NELSON, JEDDAH]]);
    // The Jeddah Tower stands nowhere yet and is not gone: it is in no list and no section.
    expect(rows).toEqual([
      { id: NELSON, shown: false, in_section: true, mark: {
        cause: 'place', ending: 'destroyed', until: { year: 1966, month: null, day: null, span: null, circa: false },
        tickable: true, kept_outside: false,
      } },
      { id: JEDDAH, shown: false, in_section: false, mark: null },
    ]);
  });

  it('says how its listing ended: dropped where another entry took it in, delisted where its list struck it off (#2838)', async () => {
    // The fixture's place stands in for Château de Chambord (dropped, inside the Loire Valley) and for Liverpool (delisted).
    const { rows: [record] } = await pool.query<{ id: number }>(
      'SELECT id FROM source_records WHERE experience_id = $1 AND kind_id IS NOT NULL', [JEDDAH]);
    for (const ending of ['dropped', 'delisted'] as const) {
      await setListed([record.id], 'former', ending);
      const { rows } = await pool.query<{ mark: unknown }>(
        `SELECT (SELECT ${noLongerMarkSql('m', 'e', TODAY)} FROM source_records m WHERE m.id = $2) AS mark
           FROM experiences e WHERE e.id = $1`, [JEDDAH, record.id]);
      expect(rows[0].mark).toMatchObject({ cause: 'delisted', ending });
    }
  });

  it('takes no tick where it ended before 1900: Old St. Peter\'s stood until 1505 (ADR-0225 d44)', async () => {
    // The fixture's own place stands in for the basilica: from 326 until 1505, how it ended not said.
    await runSays(NELSON, [{ from: year(326), ended: true, until: { ...year(1505), property: 'P576' }, ending: null, what: null }]);

    const { rows } = await pool.query<{ mark: { tickable: boolean; ending: string | null } }>(
      `SELECT (SELECT ${noLongerMarkSql('m', 'e', TODAY)} FROM source_records m WHERE m.experience_id = e.id AND m.kind_id IS NOT NULL) AS mark
         FROM experiences e WHERE e.id = $1`, [NELSON]);
    expect(rows[0].mark).toMatchObject({ cause: 'place', ending: null, tickable: false, until: expect.objectContaining({ year: 1505 }) });
  });

  it("gives its card both periods of a place rebuilt: the Cathedral of Christ the Saviour's dates line (#2649)", async () => {
    // The fixture's own place stands in for the cathedral: built 1883, destroyed on 5 December 1931, and, to read one, opened again in 2000 (#3355).
    const day = (y: number, m: number, d: number): SourcedDate => ({ ...year(y), month: m, day: d, property: 'P576' });
    await runSays(NELSON, [
      { from: year(1883), ended: true, until: day(1931, 12, 5), ending: 'destroyed', what: null },
      { from: { ...year(2000), property: 'P1619' }, ended: false, until: null, ending: null, what: null },
    ]);

    const { rows } = await pool.query<{ time: Parameters<typeof placeTimeOf>[0] }>(
      `SELECT ${placeTimeSql('e')} AS time FROM experiences e WHERE e.id = $1`, [NELSON]);
    const at = (y: number, month: number | null = null, d: number | null = null) => ({ year: y, month, day: d, span: null, circa: false });
    expect(placeTimeOf(rows[0].time)).toEqual({
      stood: [
        { from: { ...at(1883), opening: false }, ended: true, until: at(1931, 12, 5), ending: 'destroyed' },
        { from: { ...at(2000), opening: true }, ended: false, until: null, ending: null },
      ],
      sited: [],
      used: [],
      founded: null, ruined: [], secular: [],
      kinds: [],
    });
  });

  it('gives a card with no period an empty time, which draws no line', async () => {
    const { rows } = await pool.query<{ time: Parameters<typeof placeTimeOf>[0] }>(
      `SELECT ${placeTimeSql('e')} AS time FROM experiences e WHERE e.id = $1`, [KAKHOVKA]);
    expect(placeTimeOf(rows[0].time)).toEqual({ stood: [], sited: [], used: [], founded: null, ruined: [], secular: [], kinds: [] });
  });

  it('is never asked about when its source stops listing it, while a place yet to open is', async () => {
    await runSays(NELSON, [{ from: year(1809), ended: true, until: { ...year(1966), property: 'P576' }, ending: 'destroyed', what: null }]);
    await runSays(JEDDAH, [open(year(2028))]);
    const seen = await pool.query<{ ids: string[] | null }>(
      'SELECT array_agg(external_id) AS ids FROM source_records WHERE source_id = $1 AND NOT (experience_id = ANY($2::int[]))',
      [runSource, [NELSON, JEDDAH]],
    );

    const marked = await flagMissingExperiences(runSource, 0, false, seen.rows[0].ids ?? []);

    expect(marked.map(record => record.experienceId)).toEqual([JEDDAH]);
  });
});
