/**
 * A visit's trips, each with an approximate date (#2120, ADR-0202), against
 * PostgreSQL: the Uffizi with a trip in March 2022 and one in 2015, as the
 * place's card lists them. A trip is its traveller's alone: another
 * traveller's id answers 404. Unticking the place takes its trips with it,
 * and the untick's Undo puts both back, a trip added while the untick waited
 * for the visit among them. A removed trip's Undo puts it back under the
 * traveller's own visit only, never ticking (#2890). Ids are the fixture's own, deleted before and
 * after; the dependants cascade.
 */
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { pool } from './index.js';
import { MEMBERSHIPS } from './membership.js';
import { unmarkVisited } from '../controllers/experience/experienceVisitController.js';
import {
  addTrip, addTrips, changeTrip, changeTrips, getTrips, removeTrip, restoreTrip, restoreVisits,
} from '../controllers/experience/tripController.js';
import {
  RESTORE_LIMITS, TOO_MANY_TRIPS, TOO_MUCH_TO_UNDO, TRIPS_PER_VISIT, restoreVisitsBodySchema,
} from '../types/trips.js';

const UFFIZI = 9461;
const PLACE = { of: 'place' as const, id: UFFIZI };
const TRAVELLER = '00000000-0000-4000-8000-000000009461';
const OTHER = '00000000-0000-4000-8000-000000009462';

let travellerId = 0;
let otherId = 0;

async function clear(): Promise<void> {
  await pool.query('DELETE FROM experiences WHERE id = $1', [UFFIZI]);
  await pool.query('DELETE FROM users WHERE uuid = ANY($1::text[])', [[TRAVELLER, OTHER]]);
}

const caller = (id: number) => ({ id, role: 'user' }) as Express.User;
const date = (year: number | null, month: number | null = null, day: number | null = null) => ({ year, month, day });
const add = (who: number, d: ReturnType<typeof date>) =>
  addTrip({ params: { experienceId: UFFIZI }, body: d, caller: caller(who) });
/** More undated trips on a visit than adding allows, as a merge can leave one. */
const fill = (tripId: number, more: number) => pool.query(
  `INSERT INTO user_visit_trips (visit_id) SELECT visit_id FROM user_visit_trips, generate_series(1, $2::int) WHERE id = $1`,
  [tripId, more],
);
/** Waits until a statement of another connection waits for a lock the backend `pid` holds. */
async function blockedBy(pid: number): Promise<void> {
  for (let tries = 0; tries < 250; tries += 1) {
    const { rows: [{ waiting }] } = await pool.query<{ waiting: boolean }>(
      'SELECT EXISTS (SELECT 1 FROM pg_stat_activity WHERE $1 = ANY(pg_blocking_pids(pid))) AS waiting', [pid],
    );
    if (waiting) return;
    await new Promise(resolve => setTimeout(resolve, 20));
  }
  throw new Error(`nothing waited for backend ${pid}`);
}
const dates = async (who: number) =>
  (await getTrips({ params: { experienceId: UFFIZI }, caller: caller(who) })).trips.map(t => [t.year, t.month, t.day]);

beforeEach(async () => {
  await clear();
  [travellerId, otherId] = (await pool.query<{ id: number }>(
    `INSERT INTO users (uuid, display_name, role) VALUES ($1, 'A traveller', 'user'), ($2, 'Another', 'user') RETURNING id`,
    [TRAVELLER, OTHER],
  )).rows.map(row => row.id);
  await pool.query(
    `INSERT INTO experiences (id, name, location)
     VALUES ($1, 'Uffizi Gallery (trips fixture)', ST_SetSRID(ST_MakePoint(11.2553, 43.7678), 4326))`,
    [UFFIZI],
  );
  await pool.query(
    `INSERT INTO ${MEMBERSHIPS} (experience_id, kind_id, source_id, external_id, curation_state, published_at)
     SELECT $1, s.kind_id, s.id, $2, 'auto', NOW() FROM experience_sources s WHERE s.name = 'Art Museums'`,
    [UFFIZI, `Q${UFFIZI}001`],
  );
});

afterAll(async () => {
  await clear();
  await pool.end();
});

describe("a visit's trips (#2120)", () => {
  it('ticks the place with its first trip, and lists the trips newest first, an undated one last', async () => {
    await add(travellerId, date(2015));
    await add(travellerId, date(null));
    await add(travellerId, date(2022, 3));

    const answer = await getTrips({ params: { experienceId: UFFIZI }, caller: caller(travellerId) });
    expect(answer.visited).toBe(true);
    expect(await dates(travellerId)).toEqual([[2022, 3, null], [2015, null, null], [null, null, null]]);
  });

  it('changes a date in place, and keeps the visit when the last trip goes', async () => {
    const { trip } = await add(travellerId, date(2015));
    await changeTrip({ params: { tripId: trip.id }, body: date(2015, 5), caller: caller(travellerId) });
    expect(await dates(travellerId)).toEqual([[2015, 5, null]]);

    await removeTrip({ params: { tripId: trip.id }, caller: caller(travellerId) });
    const answer = await getTrips({ params: { experienceId: UFFIZI }, caller: caller(travellerId) });
    expect(answer).toMatchObject({ visited: true, trips: [] });
  });

  it("answers 404 for another traveller's trip, and changes nothing", async () => {
    const { trip } = await add(travellerId, date(2022, 3));

    await expect(changeTrip({ params: { tripId: trip.id }, body: date(1999), caller: caller(otherId) }))
      .rejects.toMatchObject({ statusCode: 404 });
    await expect(removeTrip({ params: { tripId: trip.id }, caller: caller(otherId) }))
      .rejects.toMatchObject({ statusCode: 404 });
    expect(await dates(travellerId)).toEqual([[2022, 3, null]]);
    expect(await getTrips({ params: { experienceId: UFFIZI }, caller: caller(otherId) }))
      .toMatchObject({ visited: false, trips: [] });
  });

  it('dates several places at once, only those the traveller has a visit on, and moves several trips at once', async () => {
    const ignored = await addTrips({ body: { visits: [PLACE], date: date(2015) }, caller: caller(travellerId) });
    expect(ignored.trips).toEqual([]);

    await add(travellerId, date(null));
    // The places are a set: the Uffizi named twice still takes one trip.
    const added = await addTrips({ body: { visits: [PLACE, PLACE], date: date(2015) }, caller: caller(travellerId) });
    expect(added.trips).toEqual([{ visitOf: PLACE, trip: expect.objectContaining({ year: 2015, month: null }) }]);

    const moves = [{ id: added.trips[0].trip.id, date: date(2016, 5) }];
    expect((await changeTrips({ body: { trips: moves }, caller: caller(otherId) })).trips).toEqual([]);
    const moved = await changeTrips({ body: { trips: moves }, caller: caller(travellerId) });
    expect(moved.trips).toEqual([{ visitOf: PLACE, trip: expect.objectContaining({ year: 2016, month: 5, day: null }) }]);
    expect(await dates(travellerId)).toEqual([[2016, 5, null], [null, null, null]]);
  });

  it('moves a trip named with the date it holds, and leaves one changed meanwhile as it is', async () => {
    // The offer guessed today for the Uffizi; another tab then set 2015 on one of its two trips.
    const guessed = await add(travellerId, date(2026, 11, 14));
    const changed = await add(travellerId, date(2026, 11, 14));
    await changeTrip({ params: { tripId: changed.trip.id }, body: date(2015), caller: caller(travellerId) });

    const moves = [guessed, changed].map(({ trip }) => ({ id: trip.id, date: date(2019), from: date(2026, 11, 14) }));
    const moved = await changeTrips({ body: { trips: moves }, caller: caller(travellerId) });
    expect(moved.trips.map(t => t.trip.id)).toEqual([guessed.trip.id]);
    expect(await dates(travellerId)).toEqual([[2019, null, null], [2015, null, null]]);

    // The Undo moves back only what still holds the answer: 2015 stays.
    const back = [guessed, changed].map(({ trip }) => ({ id: trip.id, date: date(2026, 11, 14), from: date(2019) }));
    expect((await changeTrips({ body: { trips: back }, caller: caller(travellerId) })).trips.map(t => t.trip.id))
      .toEqual([guessed.trip.id]);
    expect(await dates(travellerId)).toEqual([[2026, 11, 14], [2015, null, null]]);
  });

  it('takes a trip up to the 365th, and refuses the next in words', async () => {
    const { trip } = await add(travellerId, date(2000));
    await pool.query(
      `INSERT INTO user_visit_trips (visit_id, year, first_day, last_day)
       SELECT visit_id, 2001, date_first(2001, NULL, NULL, NULL), date_last(2001, NULL, NULL, NULL)
         FROM user_visit_trips, generate_series(1, $2::int)
        WHERE id = $1`,
      [trip.id, TRIPS_PER_VISIT - 2],
    );
    await add(travellerId, date(2002));

    await expect(add(travellerId, date(2003))).rejects.toMatchObject({ statusCode: 400, message: TOO_MANY_TRIPS });
    expect(await dates(travellerId)).toHaveLength(TRIPS_PER_VISIT);
  });

  it('refuses a day the month does not have', async () => {
    const { trip } = await add(travellerId, date(2023, 2));
    await expect(pool.query(
      'UPDATE user_visit_trips SET day = 29, first_day = date_first(2023, 2::smallint, 29::smallint, NULL), last_day = date_last(2023, 2::smallint, 29::smallint, NULL) WHERE id = $1',
      [trip.id],
    )).rejects.toThrow(/date field value out of range/);
  });

  it('writes beside every date the days it may be, and the schema holds them to it (#1719)', async () => {
    const days = async () => (await pool.query<{ year: number | null; month: number | null; day: number | null; first: number | null; last: number | null }>(
      `SELECT t.year, t.month, t.day, t.first_day - day_index(t.year, COALESCE(t.month, 1), COALESCE(t.day, 1)) AS first,
              t.last_day - day_index(t.year, COALESCE(t.month, 12), COALESCE(t.day, 31)) AS last
         FROM user_visit_trips t JOIN user_visits v ON v.id = t.visit_id
        WHERE v.experience_id = $1 ORDER BY t.id`, [UFFIZI],
    )).rows;
    // March 2022 is 1 to 31 March, 2015 the whole year, 14 November 2026 that day; a trip with no date has none.
    const march = await add(travellerId, date(2022, 3));
    await add(travellerId, date(2015));
    await add(travellerId, date(2026, 11, 14));
    const undated = await add(travellerId, date(null));
    expect(await days()).toEqual([
      { year: 2022, month: 3, day: null, first: 0, last: 0 },
      { year: 2015, month: null, day: null, first: 0, last: 0 },
      { year: 2026, month: 11, day: 14, first: 0, last: 0 },
      { year: null, month: null, day: null, first: null, last: null },
    ]);
    // A change of date moves them, one trip or several at once.
    await changeTrip({ params: { tripId: march.trip.id }, body: date(2022, 3, 8), caller: caller(travellerId) });
    await changeTrips({ body: { trips: [{ id: undated.trip.id, date: date(1999) }] }, caller: caller(travellerId) });
    expect((await days()).map(({ first, last }) => [first, last])).toEqual([[0, 0], [0, 0], [0, 0], [0, 0]]);
    // A date written without its days, or with another's, is refused.
    await expect(pool.query('UPDATE user_visit_trips SET year = 1998 WHERE id = $1', [undated.trip.id]))
      .rejects.toThrow(/user_visit_trips_outer_days/);
  });

  it('gives the untick its trips back, and its Undo restores the visit with them', async () => {
    await add(travellerId, date(2022, 3));
    await add(travellerId, date(2015));

    const answer = await unmarkVisited({ params: { experienceId: UFFIZI }, caller: caller(travellerId) });
    expect(answer.removed).toEqual([expect.objectContaining({
      visitOf: PLACE, trips: [{ ...date(2022, 3), venueId: null }, { ...date(2015), venueId: null }],
    })]);
    expect((await getTrips({ params: { experienceId: UFFIZI }, caller: caller(travellerId) })).visited).toBe(false);

    await restoreVisits({ body: { visits: answer.removed }, caller: caller(travellerId) });
    expect(await dates(travellerId)).toEqual([[2022, 3, null], [2015, null, null]]);
  });

  it('gives back a trip added while the untick waited for the visit, and its Undo restores it', async () => {
    await add(travellerId, date(2015));

    // The second trip added by the real addTrip on a connection whose
    // transaction stays open, holding the visit row its upsert wrote.
    const adding = await pool.connect();
    const spy = vi.spyOn(pool, 'query');
    try {
      await adding.query('BEGIN');
      const { rows: [{ pid }] } = await adding.query<{ pid: number }>('SELECT pg_backend_pid() AS pid');
      spy.mockImplementationOnce(((text: string, values: unknown[]) => adding.query(text, values)) as never);
      await add(travellerId, date(2022, 3));

      const unticking = unmarkVisited({ params: { experienceId: UFFIZI }, caller: caller(travellerId) });
      await blockedBy(pid);
      await adding.query('COMMIT');
      const answer = await unticking;

      expect(answer.removed).toEqual([expect.objectContaining({
        visitOf: PLACE, trips: [{ ...date(2022, 3), venueId: null }, { ...date(2015), venueId: null }],
      })]);
      expect((await getTrips({ params: { experienceId: UFFIZI }, caller: caller(travellerId) })).visited).toBe(false);
      await restoreVisits({ body: { visits: answer.removed }, caller: caller(travellerId) });
      expect(await dates(travellerId)).toEqual([[2022, 3, null], [2015, null, null]]);
    } finally {
      spy.mockRestore();
      await adding.query('ROLLBACK');
      adding.release();
    }
  });

  it('removes a visit holding as many trips as an Undo puts back, and restores it whole', async () => {
    const { trip } = await add(travellerId, date(2000));
    await fill(trip.id, RESTORE_LIMITS.trips - 1);

    const answer = await unmarkVisited({ params: { experienceId: UFFIZI }, caller: caller(travellerId) });
    expect(answer.removed[0].trips).toHaveLength(RESTORE_LIMITS.trips);
    await restoreVisits({ body: restoreVisitsBodySchema.parse({ visits: answer.removed }), caller: caller(travellerId) });
    expect(await dates(travellerId)).toHaveLength(RESTORE_LIMITS.trips);
  });

  it('deletes nothing where the removal would take more than an Undo puts back, and says what to do', async () => {
    const { trip } = await add(travellerId, date(2000));
    await fill(trip.id, RESTORE_LIMITS.trips);

    await expect(unmarkVisited({ params: { experienceId: UFFIZI }, caller: caller(travellerId) }))
      .rejects.toMatchObject({ statusCode: 400, message: TOO_MUCH_TO_UNDO });
    expect(await dates(travellerId)).toHaveLength(RESTORE_LIMITS.trips + 1);
  });

  it("puts a removed trip back by its Undo, under the traveller's own visit only and never ticking (#2890)", async () => {
    const { trip } = await add(travellerId, date(2022, 3));
    await add(travellerId, date(2015));
    const restore = (who: number) => restoreTrip({ body: { visitOf: PLACE, ...date(2022, 3) }, caller: caller(who) });

    await removeTrip({ params: { tripId: trip.id }, caller: caller(travellerId) });
    // Another traveller with no visit on the Uffizi is answered as for a missing one, and ticks nothing.
    await expect(restore(otherId)).rejects.toMatchObject({ statusCode: 404 });
    expect(await getTrips({ params: { experienceId: UFFIZI }, caller: caller(otherId) }))
      .toMatchObject({ visited: false, trips: [] });
    // One with a visit of their own takes the trip on theirs, never on the traveller's.
    await add(otherId, date(1999));
    await restore(otherId);
    expect(await dates(otherId)).toEqual([[2022, 3, null], [1999, null, null]]);
    expect(await dates(travellerId)).toEqual([[2015, null, null]]);

    const back = await restore(travellerId);
    expect(back).toMatchObject({ visitOf: PLACE, trip: { year: 2022, month: 3, day: null, doesNotFit: null } });
    expect(await dates(travellerId)).toEqual([[2022, 3, null], [2015, null, null]]);

    // Once the place is unticked, the Undo of a trip removed before has no visit to go under.
    await unmarkVisited({ params: { experienceId: UFFIZI }, caller: caller(travellerId) });
    await expect(restore(travellerId)).rejects.toMatchObject({ statusCode: 404 });
    expect((await getTrips({ params: { experienceId: UFFIZI }, caller: caller(travellerId) })).visited).toBe(false);
  });

  it("refuses a removed trip's Undo in words on a visit that holds 365 trips since", async () => {
    const { trip } = await add(travellerId, date(2000));
    await fill(trip.id, TRIPS_PER_VISIT - 1);

    await expect(restoreTrip({ body: { visitOf: PLACE, ...date(2003) }, caller: caller(travellerId) }))
      .rejects.toMatchObject({ statusCode: 400, message: TOO_MANY_TRIPS });
    expect(await dates(travellerId)).toHaveLength(TRIPS_PER_VISIT);
  });
});
