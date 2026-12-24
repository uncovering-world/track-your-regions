/**
 * A trip is held to what stood (#2653, ADR-0224 decision 6, ADR-0225
 * decisions 41, 43 and 44), against PostgreSQL, since the rule is
 * `trip_misfit()`'s: Nelson's Pillar takes a trip of 1966 and refuses one of
 * 1970; the Cathedral of Christ the Saviour refuses 1980, between its
 * destruction and its rebuilding; the Sydney Opera House refuses 1965; *The
 * Concert* is refused at the Gardner in 2005 and the Pergamon Altar in 2025;
 * the Jeddah Tower and Old St. Peter's Basilica take no tick. A refusal says
 * why and asks again, and writes nothing. A trip written before its place's
 * dates were read is kept and flagged, and an untick's Undo, or a removed
 * trip's (#2890), puts it back as it was. Ids and names are the fixture's own,
 * deleted before and after.
 */
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { inTransaction, pool } from './index.js';
import { lockExperience } from './experienceWriter.js';
import { CURATOR_SOURCE_ID, MEMBERSHIPS } from './membership.js';
import { TODAY } from './readDays.js';
import { writeClosure, writePlacePeriods, type SourcedDate, type SourcedPeriod } from './placePeriodsWriter.js';
import { writeLinkPeriods, type LinkPeriod } from './linkPeriodsWriter.js';
import { markVisited, unmarkVisited } from '../controllers/experience/experienceVisitController.js';
import { markTreasureViewed } from '../controllers/experience/experienceTreasureController.js';
import { noLongerMarkSql } from '../controllers/experience/noLongerSection.js';
import {
  addTrip, addTrips, addWorkTrip, changeTrip, changeTrips, getTrips, getWorkTrips, removeTrip, restoreTrip, restoreVisits,
} from '../controllers/experience/tripController.js';
import { TRIPS_PER_VISIT } from '../types/trips.js';

const NELSON = 8937;
const CATHEDRAL = 8938;
const OPERA = 8939;
const JEDDAH = 8940;
const OLD_ST_PETER = 8941;
const GARDNER = 8942;
const PERGAMON = 8943;
const PLACES = [NELSON, CATHEDRAL, OPERA, JEDDAH, OLD_ST_PETER, GARDNER, PERGAMON];
const CONCERT = 'Q1316284-visit-fits-fixture';
const ALTAR = 'Q156161-visit-fits-fixture';
const PIETA = 'pieta-old-st-peter-visit-fits-fixture';
const TRAVELLER = '00000000-0000-4000-8000-000000008937';
/** The Jeddah Tower's opening and the Pergamon Museum's reopening, kept ahead of whatever day the spec runs on. */
const OPENS = new Date().getFullYear() + 3;
const REOPENS = new Date().getFullYear() + 1;

let travellerId = 0;
let concert = 0;
let altar = 0;
let concertLink = 0;

const caller = () => ({ id: travellerId, role: 'user' }) as Express.User;
const date = (year: number | null, month: number | null = null, day: number | null = null) => ({ year, month, day });
const on = (year: number, month: number | null = null, day: number | null = null): SourcedDate =>
  ({ year, month, day, span: null, circa: false, property: null, statement: null });
const stood = (from: SourcedDate | null, until: SourcedDate | null, ending: SourcedPeriod['ending'] = null): SourcedPeriod =>
  ({ from, ended: until !== null, until, ending, what: null });

async function clear(): Promise<void> {
  await pool.query('DELETE FROM users WHERE uuid = $1', [TRAVELLER]);
  await pool.query('DELETE FROM treasures WHERE external_id = ANY($1::text[])', [[CONCERT, ALTAR, PIETA]]);
  await pool.query('DELETE FROM experiences WHERE id = ANY($1::int[])', [PLACES]);
}

/** A place of the kind `source` fills, with a point and an admitted membership. */
async function place(id: number, name: string, source: string): Promise<void> {
  await pool.query(
    `INSERT INTO experiences (id, name, location) VALUES ($1, $2, ST_SetSRID(ST_MakePoint(10, 50), 4326))`, [id, name],
  );
  await pool.query(
    `INSERT INTO ${MEMBERSHIPS} (experience_id, kind_id, source_id, external_id, curation_state, published_at)
     SELECT $1, s.kind_id, s.id, $2, 'auto', NOW() FROM experience_sources s WHERE s.name = $3`,
    [id, `Q${id}001`, source],
  );
}

/** The place's standing periods, or its founding, as a curator writes them. */
async function standing(id: number, periods: SourcedPeriod[], says: 'stood' | 'founded' = 'stood'): Promise<void> {
  await inTransaction(async (client) => {
    const locked = await lockExperience(client, id);
    await writePlacePeriods(client, locked!.lock, says, periods, { sourceId: CURATOR_SOURCE_ID, decidedBy: travellerId });
  });
}

/** A work hung at a venue, with its periods there. */
async function work(externalId: string, name: string, venue: number, periods: LinkPeriod[]): Promise<{ work: number; link: number }> {
  const workId = (await pool.query<{ id: number }>(
    `INSERT INTO treasures (external_id, name, treasure_type, curation_state) VALUES ($1, $2, 'painting', 'verified') RETURNING id`,
    [externalId, name],
  )).rows[0].id;
  const link = (await pool.query<{ id: number }>(
    `INSERT INTO experience_treasures (experience_id, treasure_id, curation_state) VALUES ($1, $2, 'verified') RETURNING id`,
    [venue, workId],
  )).rows[0].id;
  await inTransaction(async (client) => {
    const locked = await lockExperience(client, venue);
    await writeLinkPeriods(client, locked!.lock, link, periods, { sourceId: CURATOR_SOURCE_ID, decidedBy: travellerId });
  });
  return { work: workId, link };
}

const tripOn = (id: number, d: ReturnType<typeof date>) => addTrip({ params: { experienceId: id }, body: d, caller: caller() });
const seenOn = (workId: number, venue: number, d: ReturnType<typeof date>) =>
  addWorkTrip({ params: { treasureId: workId }, body: { ...d, experienceId: venue }, caller: caller() });
const yearsOn = async (id: number) =>
  (await getTrips({ params: { experienceId: id }, caller: caller() })).trips.map(t => t.year);
const refusal = (error: string) => ({ statusCode: 409, body: { error } });

beforeEach(async () => {
  await clear();
  travellerId = (await pool.query<{ id: number }>(
    `INSERT INTO users (uuid, display_name, role) VALUES ($1, 'A traveller', 'user') RETURNING id`, [TRAVELLER],
  )).rows[0].id;
  await place(NELSON, "Nelson's Pillar", 'Monuments & memorials');
  await place(CATHEDRAL, 'Cathedral of Christ the Saviour', 'Places of worship');
  await place(OPERA, 'Sydney Opera House', 'Monuments & memorials');
  await place(JEDDAH, 'Jeddah Tower', 'Towers');
  await place(OLD_ST_PETER, "Old St. Peter's Basilica", 'Places of worship');
  await place(GARDNER, 'Isabella Stewart Gardner Museum', 'Art Museums');
  await place(PERGAMON, 'Pergamon Museum', 'Art Museums');
  await standing(NELSON, [stood(on(1809), on(1966, 3, 8), 'destroyed')]);
  await standing(CATHEDRAL, [stood(on(1883), on(1931, 12, 5), 'destroyed'), stood(on(2000), null)]);
  await standing(OPERA, [stood(on(1973), null)]);
  await standing(JEDDAH, [stood(on(OPENS), null)]);
  await standing(OLD_ST_PETER, [stood(on(320), on(1505), 'demolished')]);
  ({ work: concert, link: concertLink } = await work(CONCERT, 'The Concert', GARDNER, [
    { from: on(1903), ended: true, until: on(1990, 3, 18), ending: 'lost' },
  ]));
  ({ work: altar } = await work(ALTAR, 'Pergamon Altar', PERGAMON, [{ from: on(1930), ended: false, until: null, ending: null }]));
  await inTransaction(async (client) => {
    const locked = await lockExperience(client, PERGAMON);
    await writeClosure(client, locked!.lock, null, {
      from: on(2023, 10, 23), ended: true, until: on(REOPENS), ending: null, what: 'renovation',
    }, travellerId);
  });
});

afterAll(async () => {
  await clear();
  await pool.end();
});

describe('a trip on a place is held to what stood (ADR-0224 decision 6, ADR-0225 decision 41)', () => {
  it("takes a trip to Nelson's Pillar in 1966 and refuses one in 1970, saying why and writing nothing", async () => {
    await markVisited({ params: { experienceId: NELSON }, body: {}, caller: caller() });
    await tripOn(NELSON, date(1966));
    await tripOn(NELSON, date(1966, 3));
    await tripOn(NELSON, date(1966, 3, 8));
    await expect(tripOn(NELSON, date(1970))).rejects.toMatchObject(refusal(
      "Nelson's Pillar was destroyed on 8 March 1966. When were you there?",
    ));
    await expect(tripOn(NELSON, date(1966, 3, 9))).rejects.toMatchObject({ statusCode: 409 });
    await expect(tripOn(NELSON, date(1966, 4))).rejects.toMatchObject({ statusCode: 409 });
    // A trip with no date is never compared.
    await tripOn(NELSON, date(null));
    expect(await yearsOn(NELSON)).toEqual([1966, 1966, 1966, null]);
  });

  it('refuses the Cathedral of Christ the Saviour in 1980, between its destruction and its rebuilding', async () => {
    await expect(tripOn(CATHEDRAL, date(1980))).rejects.toMatchObject(refusal(
      'Cathedral of Christ the Saviour was destroyed on 5 December 1931 and rebuilt in 2000. When were you there?',
    ));
    // Refused, the trip ticked nothing either.
    expect((await getTrips({ params: { experienceId: CATHEDRAL }, caller: caller() })).visited).toBe(false);
    await tripOn(CATHEDRAL, date(1931));
    await tripOn(CATHEDRAL, date(2010));
    expect(await yearsOn(CATHEDRAL)).toEqual([2010, 1931]);
  });

  it('says a museum opened then, and that a building older than the museum was built, as the card does (#3355)', async () => {
    const opened = (year: number) => stood({ ...on(year), property: 'P1619' }, null);
    await standing(OPERA, [opened(1973)]);
    await expect(tripOn(OPERA, date(1965))).rejects.toMatchObject(refusal('Sydney Opera House opened in 1973. When were you there?'));
    // The Musée d'Orsay's case: a railway station of 1900, the museum in it founded in 1986.
    await standing(OPERA, [opened(1986)], 'founded');
    await expect(tripOn(OPERA, date(1965))).rejects.toMatchObject(refusal('Sydney Opera House was built in 1973. When were you there?'));
  });

  it('refuses the Sydney Opera House in 1965, before it was built, and a date changed to it', async () => {
    await expect(tripOn(OPERA, date(1965))).rejects.toMatchObject(refusal(
      'Sydney Opera House was built in 1973. When were you there?',
    ));
    const { trip } = await tripOn(OPERA, date(1973));
    await expect(changeTrip({ params: { tripId: trip.id }, body: date(1965), caller: caller() }))
      .rejects.toMatchObject({ statusCode: 409 });
    expect(await yearsOn(OPERA)).toEqual([1973]);
  });

  it('dates no place of a batch where one of them did not stand, and moves no trip of one', async () => {
    await markVisited({ params: { experienceId: NELSON }, body: {}, caller: caller() });
    await markVisited({ params: { experienceId: OPERA }, body: {}, caller: caller() });
    const visits = [{ of: 'place' as const, id: OPERA }, { of: 'place' as const, id: NELSON }];
    await expect(addTrips({ body: { visits, date: date(1975) }, caller: caller() })).rejects.toMatchObject(refusal(
      "Nelson's Pillar was destroyed on 8 March 1966. When were you there?",
    ));
    expect([await yearsOn(NELSON), await yearsOn(OPERA)]).toEqual([[], []]);

    const saved = await addTrips({ body: { visits, date: date(null) }, caller: caller() });
    await expect(changeTrips({
      body: { trips: saved.trips.map(({ trip }) => ({ id: trip.id, date: date(1975) })) }, caller: caller(),
    })).rejects.toMatchObject({ statusCode: 409 });
    expect([await yearsOn(NELSON), await yearsOn(OPERA)]).toEqual([[null], [null]]);
  });
});

describe("a tick's answer says when a trip on it may be dated (#3042)", () => {
  it("names Nelson's Pillar's years, not today, the cathedral's two periods, today, and nothing for a place with none", async () => {
    const ticked = async (id: number) => (await markVisited({ params: { experienceId: id }, body: {}, caller: caller() })).ticked[0].stood;
    expect(await ticked(NELSON)).toEqual({ spans: [{ from: 1809, until: 1966 }], today: false });
    expect(await ticked(CATHEDRAL)).toEqual({ spans: [{ from: 1883, until: 1931 }, { from: 2000, until: null }], today: true });
    expect(await ticked(GARDNER)).toBeNull();
  });
});

describe('a place that did not stand since 1900 takes no tick (ADR-0225 decision 44)', () => {
  it('refuses the Jeddah Tower, which has not opened, and Old St. Peter\'s Basilica, demolished in 1505', async () => {
    await expect(markVisited({ params: { experienceId: JEDDAH }, body: {}, caller: caller() })).rejects.toMatchObject(refusal(
      `Jeddah Tower has not opened yet. It opens in ${OPENS}.`,
    ));
    await expect(tripOn(JEDDAH, date(null))).rejects.toMatchObject({ statusCode: 409 });
    await expect(markVisited({ params: { experienceId: OLD_ST_PETER }, body: {}, caller: caller() })).rejects.toMatchObject(
      refusal("Old St. Peter's Basilica was demolished in 1505. No visit can be recorded before 1900."),
    );
    expect(await pool.query('SELECT 1 FROM user_visits WHERE user_id = $1', [travellerId])).toMatchObject({ rowCount: 0 });
  });

  it("ticks a work seen at Old St. Peter's Basilica but not the basilica, which the venue's own tick refuses", async () => {
    // A link with no periods holds the work every day, so the work's tick is offered.
    const { work: pieta } = await work(PIETA, 'Pietà', OLD_ST_PETER, []);
    await markTreasureViewed({ params: { treasureId: pieta }, body: { experienceId: OLD_ST_PETER }, caller: caller() });
    const { rows } = await pool.query<{ treasure_id: number | null; experience_id: number | null }>(
      'SELECT treasure_id, experience_id FROM user_visits WHERE user_id = $1', [travellerId],
    );
    expect(rows).toEqual([{ treasure_id: pieta, experience_id: null }]);
  });

  it("says so on a section's row, where Nelson's Pillar takes a tick and Old St. Peter's does not", async () => {
    const { rows } = await pool.query<{ id: number; tickable: boolean }>(
      `SELECT e.id, (${noLongerMarkSql('m', 'e', TODAY)} ->> 'tickable')::boolean AS tickable
         FROM experiences e JOIN ${MEMBERSHIPS} m ON m.experience_id = e.id
        WHERE e.id = ANY($1::int[]) ORDER BY e.id`, [[NELSON, OLD_ST_PETER]],
    );
    expect(rows).toEqual([{ id: NELSON, tickable: true }, { id: OLD_ST_PETER, tickable: false }]);
  });
});

describe('a work seen is held to its time at the venue and the venue\'s closures (ADR-0225 decision 43)', () => {
  it('refuses The Concert at the Gardner in 2005, and takes it in 1985', async () => {
    await markTreasureViewed({ params: { treasureId: concert }, body: { experienceId: GARDNER }, caller: caller() });
    await expect(seenOn(concert, GARDNER, date(2005))).rejects.toMatchObject(refusal(
      'The Concert has been missing from Isabella Stewart Gardner Museum since 18 March 1990. When did you see it?',
    ));
    await seenOn(concert, GARDNER, date(1985));
    const trips = await pool.query(
      'SELECT t.year, t.at_link_id FROM user_visit_trips t JOIN user_visits v ON v.id = t.visit_id WHERE v.treasure_id = $1',
      [concert],
    );
    expect(trips.rows).toEqual([{ year: 1985, at_link_id: concertLink }]);
  });

  it('refuses the Pergamon Altar in 2025, while the museum is closed, and takes it in 2023 and the museum in 2025', async () => {
    await markTreasureViewed({ params: { treasureId: altar }, body: { experienceId: PERGAMON }, caller: caller() });
    await expect(seenOn(altar, PERGAMON, date(2025))).rejects.toMatchObject(refusal(
      `Pergamon Museum has been closed since 23 October 2023 and reopens in ${REOPENS}. When did you see it?`,
    ));
    await seenOn(altar, PERGAMON, date(2023));
    // A closure refuses no visit to the place: only what was seen inside it.
    await tripOn(PERGAMON, date(2025));
    expect((await getWorkTrips({ params: { treasureId: altar }, caller: caller() })).trips.map(t => t.year)).toEqual([2023]);
    expect(await yearsOn(PERGAMON)).toEqual([2025]);
  });
});

describe('what a refusal names, and what it leaves out', () => {
  it('names no closure of two in the trip\'s days, since either may be the one that refused it', async () => {
    await inTransaction(async (client) => {
      const locked = await lockExperience(client, PERGAMON);
      await writeClosure(client, locked!.lock, null, {
        from: on(2025, 6, 1), ended: true, until: on(2025, 6, 2), ending: null, what: 'repair',
      }, travellerId);
    });
    await markTreasureViewed({ params: { treasureId: altar }, body: { experienceId: PERGAMON }, caller: caller() });
    await expect(seenOn(altar, PERGAMON, date(2025))).rejects.toMatchObject(refusal(
      'Pergamon Museum was closed then. When did you see it?',
    ));
  });

  it('dates the places of a batch that can take a trip, and a full visit refuses none of them', async () => {
    await markVisited({ params: { experienceId: OPERA }, body: {}, caller: caller() });
    await markVisited({ params: { experienceId: NELSON }, body: {}, caller: caller() });
    await pool.query(
      `INSERT INTO user_visit_trips (visit_id) SELECT v.id FROM user_visits v, generate_series(1, $2::int)
        WHERE v.user_id = $1 AND v.experience_id = $3`, [travellerId, TRIPS_PER_VISIT, OPERA],
    );
    const visits = [{ of: 'place' as const, id: OPERA }, { of: 'place' as const, id: NELSON }];
    const { trips } = await addTrips({ body: { visits, date: date(1965) }, caller: caller() });
    expect(trips.map(({ visitOf, trip }) => [visitOf.id, trip.year])).toEqual([[NELSON, 1965]]);
  });
});

describe('a trip that no longer fits is flagged, never deleted (ADR-0225 decision 41)', () => {
  it("keeps a 1970 trip to Nelson's Pillar written before its dates were read, says why, and its Undo puts it back", async () => {
    await standing(NELSON, []);
    await tripOn(NELSON, date(1970));
    await standing(NELSON, [stood(on(1809), on(1966, 3, 8), 'destroyed')]);

    const flagged = [{
      year: 1970,
      doesNotFit: "Nelson's Pillar was destroyed on 8 March 1966. Change the date or remove this trip.",
    }];
    const read = async () => (await getTrips({ params: { experienceId: NELSON }, caller: caller() })).trips
      .map(({ year, doesNotFit }) => ({ year, doesNotFit }));
    expect(await read()).toEqual(flagged);

    // An untick's Undo carries the trip as it was: never refused by it.
    const { removed } = await unmarkVisited({ params: { experienceId: NELSON }, caller: caller() });
    await restoreVisits({ body: { visits: removed }, caller: caller() });
    expect(await read()).toEqual(flagged);
  });

  it("puts back a removed 1970 trip to Nelson's Pillar by its Undo, flagged, which adding it again refuses (#2890)", async () => {
    await standing(NELSON, []);
    const { trip } = await tripOn(NELSON, date(1970));
    await standing(NELSON, [stood(on(1809), on(1966, 3, 8), 'destroyed')]);

    const removed = await removeTrip({ params: { tripId: trip.id }, caller: caller() });
    expect(removed).toMatchObject({ visitOf: { of: 'place', id: NELSON }, trip: { year: 1970 }, venueId: null });
    await expect(tripOn(NELSON, date(1970))).rejects.toMatchObject(refusal(
      "Nelson's Pillar was destroyed on 8 March 1966. When were you there?",
    ));

    const flagged = "Nelson's Pillar was destroyed on 8 March 1966. Change the date or remove this trip.";
    const back = await restoreTrip({ body: { visitOf: removed.visitOf, ...date(1970) }, caller: caller() });
    expect(back).toMatchObject({ visitOf: { of: 'place', id: NELSON }, trip: { year: 1970, doesNotFit: flagged } });
    expect((await getTrips({ params: { experienceId: NELSON }, caller: caller() })).trips
      .map(({ year, doesNotFit }) => ({ year, doesNotFit }))).toEqual([{ year: 1970, doesNotFit: flagged }]);
  });

  it('puts back The Concert seen at the Gardner in 2005, written before its loss, at the venue its removal named (#2890)', async () => {
    await inTransaction(async (client) => {
      const locked = await lockExperience(client, GARDNER);
      await writeLinkPeriods(client, locked!.lock, concertLink, [{ from: on(1903), ended: false, until: null, ending: null }],
        { sourceId: CURATOR_SOURCE_ID, decidedBy: travellerId });
    });
    await markTreasureViewed({ params: { treasureId: concert }, body: { experienceId: GARDNER }, caller: caller() });
    const { trip } = await seenOn(concert, GARDNER, date(2005));
    await inTransaction(async (client) => {
      const locked = await lockExperience(client, GARDNER);
      await writeLinkPeriods(client, locked!.lock, concertLink, [{ from: on(1903), ended: true, until: on(1990, 3, 18), ending: 'lost' }],
        { sourceId: CURATOR_SOURCE_ID, decidedBy: travellerId });
    });

    const removed = await removeTrip({ params: { tripId: trip.id }, caller: caller() });
    expect(removed.venueId).toBe(GARDNER);
    const back = await restoreTrip({
      body: { visitOf: removed.visitOf, ...date(2005), venueId: removed.venueId }, caller: caller(),
    });
    expect(back.trip.doesNotFit).toBe(
      'The Concert has been missing from Isabella Stewart Gardner Museum since 18 March 1990. Change the date or remove this trip.',
    );
    const trips = await pool.query(
      'SELECT t.year, t.at_link_id FROM user_visit_trips t JOIN user_visits v ON v.id = t.visit_id WHERE v.treasure_id = $1',
      [concert],
    );
    expect(trips.rows).toEqual([{ year: 2005, at_link_id: concertLink }]);
  });

  it('puts back the Pergamon Altar seen in 2019, before a closure that year was written (#2890)', async () => {
    await markTreasureViewed({ params: { treasureId: altar }, body: { experienceId: PERGAMON }, caller: caller() });
    const { trip } = await seenOn(altar, PERGAMON, date(2019));
    await inTransaction(async (client) => {
      const locked = await lockExperience(client, PERGAMON);
      await writeClosure(client, locked!.lock, null, {
        from: on(2019, 1, 1), ended: true, until: on(2019, 12, 31), ending: null, what: 'repair',
      }, travellerId);
    });

    const removed = await removeTrip({ params: { tripId: trip.id }, caller: caller() });
    await expect(seenOn(altar, PERGAMON, date(2019))).rejects.toMatchObject({ statusCode: 409 });
    const back = await restoreTrip({
      body: { visitOf: removed.visitOf, ...date(2019), venueId: removed.venueId }, caller: caller(),
    });
    expect(back.trip).toMatchObject({ year: 2019, doesNotFit: expect.stringMatching(/^Pergamon Museum was closed .*Change the date or remove this trip\.$/) });
    expect((await getWorkTrips({ params: { treasureId: altar }, caller: caller() })).trips.map(t => t.year)).toEqual([2019]);
  });
});
