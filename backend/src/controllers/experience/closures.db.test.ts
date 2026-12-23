import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { pool, rollbackQuietly } from '../../db/index.js';
import { lockExperience } from '../../db/experienceWriter.js';
import { writeClosure, type SourcedDate } from '../../db/placePeriodsWriter.js';
import { withdrawTimeProposals, writeTimeProposals, type ReadProposal } from '../../db/timeProposalWriter.js';
import { experiencesByRegionQuerySchema } from '../../types/index.js';
import { getExperience, getExperiencesByRegion } from './experienceQueryController.js';
import { answerTimeProposalUnderLock } from './timeProposals.js';
import { marksOf } from './closureMarks.js';
import { changePlaceClosure, getPlaceClosures } from './closuresController.js';

/**
 * A place's closures and seasons, from OpenStreetMap's proposal to the mark a
 * reader sees (#2649, ADR-0217 decisions 9 and 13), against PostgreSQL: the
 * marks are read by the list's ids, a closure is in force by the generated
 * days and `current_day_index()`, and a refused value is kept by a unique
 * index, which only the database can run.
 *
 * The fixture is the Pergamon Museum as it sits in Berlin: one place, offered
 * in Archaeology alone, whose object reads `off`. Ids are the fixture's own,
 * deleted before and after.
 */

const PLACE = 9914;
// The scenarios are dated from today, so a closure meant to be in force or ahead stays so whatever the year.
const THIS = new Date().getUTCFullYear();
const NEXT = THIS + 1;
const QID = 'Q9914001';
const USER_UUID = '00000000-0000-4000-8000-000000009914';

let regionId = 0;
let userId = 0;

async function clear(): Promise<void> {
  await pool.query('DELETE FROM experience_curation_log WHERE experience_id = $1', [PLACE]);
  await pool.query('DELETE FROM experiences WHERE id = $1', [PLACE]);
  await pool.query('DELETE FROM users WHERE uuid = $1', [USER_UUID]);
}

/** A proposal as the run's pass reads it off the Pergamon Museum's way. */
function proposal(over: Partial<ReadProposal>): ReadProposal {
  return {
    experienceId: PLACE, what: 'closure', from: null, until: null, seasonFromMonth: null, seasonUntilMonth: null,
    osmRef: 'way/313659704', openingHours: 'off', osmName: 'Pergamonmuseum', osmDescription: null,
    layerAsOf: '2026-11-28T00:00:00Z', fingerprint: 'way/313659704:off', ...over,
  };
}

async function proposalId(fingerprint: string): Promise<number> {
  const result = await pool.query<{ id: number }>(
    'SELECT id FROM experience_time_proposals WHERE experience_id = $1 AND fingerprint = $2', [PLACE, fingerprint],
  );
  return result.rows[0].id;
}

/** The id of the place's one closure. */
async function closureId(): Promise<number> {
  const result = await pool.query<{ id: number }>(
    "SELECT id FROM place_periods WHERE experience_id = $1 AND kind_id IS NULL AND says = 'closed'", [PLACE],
  );
  return result.rows[0].id;
}

/** A day as a closure states it. */
const on = (year: number, month: number | null = null, day: number | null = null): SourcedDate =>
  ({ year, month, day, span: null, circa: false, property: null, statement: null });

/** The place's closure for a renovation, as a curator records it: until a day, or with no end known. */
async function closed(from: SourcedDate | null, until: SourcedDate | null): Promise<void> {
  const client = await pool.connect();
  let unusable: Error | undefined;
  try {
    await client.query('BEGIN');
    const locked = (await lockExperience(client, PLACE))!;
    await writeClosure(client, locked.lock, null, {
      from, ended: until !== null, until, ending: null, what: 'renovation',
    }, userId);
    await client.query('COMMIT');
  } catch (error) {
    unusable = await rollbackQuietly(client);
    throw error;
  } finally {
    client.release(unusable);
  }
}

async function listed() {
  const response = await getExperiencesByRegion({
    params: { regionId },
    query: experiencesByRegionQuerySchema.parse({ includeChildren: 'false' }),
    caller: undefined,
  });
  return { row: response.experiences.find(r => r.id === PLACE), total: response.total };
}

beforeEach(async () => {
  await clear();
  const archaeology = (await pool.query<{ id: number }>("SELECT id FROM experience_sources WHERE name = 'Archaeology'")).rows[0].id;
  regionId = (await pool.query<{ id: number }>('SELECT id FROM regions ORDER BY id LIMIT 1')).rows[0].id;
  userId = (await pool.query<{ id: number }>(
    `INSERT INTO users (uuid, display_name) VALUES ($1, 'A curator') RETURNING id`, [USER_UUID],
  )).rows[0].id;
  await pool.query(
    `INSERT INTO experiences (id, name, location)
     VALUES ($1, 'Pergamon Museum (closures fixture)', ST_SetSRID(ST_MakePoint(13.3965, 52.5212), 4326))`,
    [PLACE],
  );
  await pool.query(
    `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at, admission)
     SELECT $1, s.kind_id, s.id, $2, 'auto', NOW(), 'admitted' FROM experience_sources s WHERE s.id = $3`,
    [PLACE, QID, archaeology],
  );
  await pool.query(
    `INSERT INTO experience_regions (experience_id, region_id, assignment_type) VALUES ($1, $2, 'manual')`,
    [PLACE, regionId],
  );
});

afterAll(async () => {
  await clear();
  await pool.end();
});

describe('a closure OpenStreetMap proposes, and its mark (#2649)', () => {
  it('reads the Pergamon Museum "Closed until" next year in its Archaeology list once completed, and still counts it', async () => {
    const before = await listed();
    expect(before.row?.closure).toBeUndefined();
    await writeTimeProposals(pool, [proposal({})], null);

    const answered = await answerTimeProposalUnderLock(PLACE, userId, null, {
      proposalId: await proposalId('way/313659704:off'), answer: 'yes', why: 'renovation',
      until: { year: NEXT, month: null, day: null }, reasonCode: 'own-website',
    });
    expect(answered.refusal).toBeUndefined();

    const after = await listed();
    expect(after.row?.kind_name).toBe('Archaeology');
    expect(after.row?.closure).toEqual({ until: { year: NEXT, month: null, day: null }, why: 'renovation' });
    expect(after.total).toBe(before.total);
    const card = await getExperience({ params: { id: PLACE }, caller: undefined });
    expect(card.closure).toEqual({ until: { year: NEXT, month: null, day: null }, why: 'renovation' });
    // Where it was read stays with what the curator confirmed (ADR-0059).
    const { rows: [period] } = await pool.query<{ osm_ref: string }>(
      `SELECT p.osm_ref FROM place_periods c JOIN experience_time_proposals p ON p.id = c.proposal_id
        WHERE c.experience_id = $1 AND c.says = 'closed'`,
      [PLACE],
    );
    expect(period.osm_ref).toBe('way/313659704');
  });

  it("keeps Turku Cathedral's two stated ends where the curator gives none", async () => {
    await writeTimeProposals(pool, [proposal({
      from: { year: THIS - 1, month: 2, day: 9 }, until: { year: NEXT + 1, month: 12, day: 2 },
      osmRef: 'way/24271466', openingHours: `${THIS - 1} Feb 09 - ${NEXT + 1} Dec 02 off`, fingerprint: 'way/24271466:turku',
    })], null);
    await answerTimeProposalUnderLock(PLACE, userId, null, {
      proposalId: await proposalId('way/24271466:turku'), answer: 'yes', reasonCode: 'official-notice',
    });
    expect((await listed()).row?.closure).toEqual({ until: { year: NEXT + 1, month: 12, day: 2 }, why: null });
  });

  it('shows no mark for a closure whose end has passed, with no run and no sweep', async () => {
    await closed(on(2025, 1, 15), on(2025, 2, 12));
    expect((await listed()).row?.closure).toBeUndefined();
    expect((await getExperience({ params: { id: PLACE }, caller: undefined })).closure).toBeNull();
  });

  it('never proposes a refused value again, and a fresh layer does not take the refusal back', async () => {
    await writeTimeProposals(pool, [proposal({})], null);
    const id = await proposalId('way/313659704:off');
    await answerTimeProposalUnderLock(PLACE, userId, null, { proposalId: id, answer: 'no', reasonCode: 'own-website' });

    expect(await writeTimeProposals(pool, [proposal({})], null)).toBe(0);
    expect(await withdrawTimeProposals(pool, [PLACE], [])).toBe(0);
    expect(await writeTimeProposals(pool, [proposal({})], null)).toBe(0);
    const open = await pool.query(
      'SELECT 1 FROM experience_time_proposals WHERE experience_id = $1 AND decided_at IS NULL AND refused_at IS NULL', [PLACE],
    );
    expect(open.rowCount).toBe(0);
    expect((await listed()).row?.closure).toBeUndefined();
  });

  it('ends a closure the place reopened from: it stays in the record and the mark goes', async () => {
    await writeTimeProposals(pool, [proposal({})], null);
    await answerTimeProposalUnderLock(PLACE, userId, null, {
      proposalId: await proposalId('way/313659704:off'), answer: 'yes', why: null, until: null, reasonCode: 'own-website',
    });
    expect((await listed()).row?.closure).toEqual({ until: null, why: null });

    await changePlaceClosure({
      params: { id: PLACE }, caller: { id: userId, role: 'admin' } as Express.User,
      body: { act: 'end', closureId: await closureId(), reasonCode: 'reopened' },
    });
    expect((await listed()).row?.closure).toBeUndefined();
    const { rows } = await pool.query("SELECT ended FROM place_periods WHERE experience_id = $1 AND says = 'closed'", [PLACE]);
    expect(rows).toEqual([{ ended: true }]);
  });

  it('never lands a word sent for a closure since taken off on the one confirmed after it', async () => {
    const curator = { id: userId, role: 'admin' } as Express.User;
    await writeTimeProposals(pool, [proposal({})], null);
    await answerTimeProposalUnderLock(PLACE, userId, null, {
      proposalId: await proposalId('way/313659704:off'), answer: 'yes', why: null, until: null, reasonCode: 'own-website',
    });
    const first = await closureId();
    await changePlaceClosure({ params: { id: PLACE }, caller: curator, body: { act: 'end', closureId: first, reasonCode: 'never-closed' } });

    // The museum's next object reads a dated closure, and a curator confirms it: it takes the first one's number.
    const dated = proposal({ from: { year: NEXT, month: 3, day: 1 }, until: { year: NEXT, month: 6, day: 30 },
      openingHours: `${NEXT} Mar 01-${NEXT} Jun 30 off`, fingerprint: `way/313659704:${NEXT} Mar 01-${NEXT} Jun 30 off` });
    await writeTimeProposals(pool, [dated], null);
    await answerTimeProposalUnderLock(PLACE, userId, null, {
      proposalId: await proposalId(dated.fingerprint), answer: 'yes', why: 'renovation', reasonCode: 'own-website',
    });

    // Confirmed today, it has not begun: the curator reads it as ahead, a reader not yet.
    expect((await getPlaceClosures({ params: { id: PLACE }, caller: curator })).closures)
      .toMatchObject([{ inForce: false, ahead: true, from: { year: NEXT, month: 3, day: 1 } }]);
    expect((await listed()).row?.closure).toBeUndefined();

    await expect(changePlaceClosure({ params: { id: PLACE }, caller: curator, body: { act: 'end', closureId: first, reasonCode: 'never-closed' } }))
      .rejects.toMatchObject({ statusCode: 409 });
    const { rows } = await pool.query("SELECT ordinal, from_year FROM place_periods WHERE experience_id = $1 AND says = 'closed'", [PLACE]);
    expect(rows).toEqual([{ ordinal: 1, from_year: NEXT }]);
  });
});

describe('the closure on a list read as of a past year (#3310)', () => {
  const markedIn = async (years: readonly number[]) => {
    const marks = await Promise.all(years.map(async (year) => (await marksOf([PLACE], { year })).get(PLACE)?.closure));
    return years.filter((_year, at) => marks[at]);
  };

  it('marks the Pergamon Museum in the years it was shut from end to end, and in none before', async () => {
    await closed(on(2023, 10, 23), on(2027));
    expect(await markedIn([1995, 2022, 2023, 2024, 2025, 2026])).toEqual([2024, 2025, 2026]);
    expect((await marksOf([PLACE], { year: 2024 })).get(PLACE)?.closure).toEqual({ until: { year: 2027, month: null, day: null }, why: 'renovation' });
  });

  it('takes the year of a start or an end stated by its year alone for one it may have been open in', async () => {
    await closed(on(2016), on(2019));
    expect(await markedIn([2015, 2016, 2017, 2018, 2019, 2020])).toEqual([2017, 2018]);
  });

  it('marks no past year where the start is not known, and still marks today', async () => {
    await closed(null, on(NEXT));
    expect(await markedIn([1995, 2020])).toEqual([]);
    expect((await listed()).row?.closure).toEqual({ until: { year: NEXT, month: null, day: null }, why: 'renovation' });
  });

  it('marks every year after its start while no end is known', async () => {
    await closed(on(2018, 3), null);
    expect(await markedIn([2017, 2018, 2019, 2024])).toEqual([2019, 2024]);
  });
});

describe('a season OpenStreetMap proposes (#2649)', () => {
  it('marks Verla open from May to September, and "usually" only where the curator says the months shift', async () => {
    const verla = 'May 01-Jun 18: Tu-Su 10:00-17:00; Oct-Apr: off';
    await writeTimeProposals(pool, [proposal({
      what: 'season', seasonFromMonth: 5, seasonUntilMonth: 9, osmRef: 'way/52114036', openingHours: verla,
      fingerprint: `way/52114036:${verla}`,
    })], null);
    await answerTimeProposalUnderLock(PLACE, userId, null, {
      proposalId: await proposalId(`way/52114036:${verla}`), answer: 'yes', reasonCode: 'own-website',
    });
    expect((await listed()).row?.season).toEqual({ from_month: 5, until_month: 9, shifts: false });
    expect((await listed()).row?.closure).toBeUndefined();
  });
});
