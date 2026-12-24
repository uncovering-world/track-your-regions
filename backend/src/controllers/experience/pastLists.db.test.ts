import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { WHOLE_REGION_LIMIT } from '@tyr/shared/catalogue';
import { PLACE_SECULAR } from '@tyr/shared/lifetime';
import { inTransaction, pool } from '../../db/index.js';
import { lockExperience } from '../../db/experienceWriter.js';
import { writeDangerStays } from '../../db/heritageWriter.js';
import { writeListings, type StoredListing } from '../../db/listingWriter.js';
import { writeConditions, writePlacePeriods, type SourcedDate, type SourcedPeriod } from '../../db/placePeriodsWriter.js';
import { placeStandsSql, type PastDays } from '../../db/readDays.js';
import { yearDaysSql } from '../../db/readerPredicates.js';
import { readRegionCounts, readRegionList } from './experienceQueryController.js';
import { writeComponentLines } from '../../services/sync/componentLineWriter.js';
import { markVisited } from './experienceVisitController.js';
import { addTrip } from './tripController.js';

/**
 * A region's lists as of a past year (#2653, ADR-0217 decisions 6 to 8),
 * against PostgreSQL, since what stood and was listed on a day is read off
 * the periods' outer days, which only the database derives. Six places of
 * the catalogue, placed in one region by hand, each as its source holds it:
 *
 * - Liverpool – Maritime Mercantile City, inscribed in 2004 and delisted on
 *   21 July 2021;
 * - the Historic Sanctuary of Machu Picchu, inscribed in 1983;
 * - the Sydney Opera House, which stands from 1973 and was inscribed in 2007;
 * - Nelson's Pillar in Dublin, which stood from 1809 until it was blown up in
 *   1966;
 * - the Cathedral of Christ the Saviour in Moscow, built in 1883, demolished
 *   in 1931 and rebuilt in 2000;
 * - the Arch of Reunification in Pyongyang, from 2001 until its demolition in
 *   2024;
 * - the Royal Castle in Warsaw, standing until 1944, rebuilt from 1971 and an
 *   art museum from 1984: as of 1950 and of 1980 it was no art museum yet,
 *   lost or standing.
 *
 * - the Euston Arch in London, built in 1837, whose demolition its source
 *   dates only to the 1960s: seeded by the spec that reads it alone.
 * - Hagia Sophia, not in worship from 1935 until 2020: seeded by the spec
 *   that reads its mark alone.
 *
 * Ids and record ids are the fixture's own. The register's time-008, -009 and
 * -011 are Liverpool's: listed in 2015 and in 2021, the year of its delisting,
 * and not in 2022 or today.
 */

const LIVERPOOL = 9861;
const MACHU_PICCHU = 9862;
const OPERA_HOUSE = 9863;
const NELSON = 9864;
const SAVIOUR = 9865;
const ARCH = 9866;
const CASTLE = 9867;
const PLACES = [LIVERPOOL, MACHU_PICCHU, OPERA_HOUSE, NELSON, SAVIOUR, ARCH, CASTLE];
const EUSTON = 9868;
const HAGIA = 9869;
const TRAVELLER = '00000000-0000-4000-8000-000000009861';
const NAMES: Record<number, string> = {
  [LIVERPOOL]: 'Liverpool – Maritime Mercantile City (past fixture)',
  [MACHU_PICCHU]: 'Historic Sanctuary of Machu Picchu (past fixture)',
  [OPERA_HOUSE]: 'Sydney Opera House (past fixture)',
  [NELSON]: "Nelson's Pillar (past fixture)",
  [SAVIOUR]: 'Cathedral of Christ the Saviour (past fixture)',
  [ARCH]: 'Arch of Reunification (past fixture)',
  [CASTLE]: 'Royal Castle in Warsaw (past fixture)',
  [EUSTON]: 'Euston Arch (past fixture)',
  [HAGIA]: 'Hagia Sophia (past fixture)',
};

let region = { id: 0, worldViewId: 0, parentId: null as number | null };

const on = (year: number, month: number | null = null, day: number | null = null): SourcedDate =>
  ({ year, month, day, span: null, circa: false, property: 'P571', statement: null });
/** A year its source knows only to the decade: "the 1960s" is 1960 to the decade. */
const inDecade = (year: number): SourcedDate => ({ ...on(year), span: 'decade' });
const stood = (from: SourcedDate, until: SourcedDate | null = null): SourcedPeriod =>
  ({ from, ended: until !== null, until, ending: until ? 'demolished' : null, what: null });
const listed = (sourceId: number, from: SourcedDate, until: SourcedDate | null = null): StoredListing =>
  ({ from, ended: until !== null, until, ending: until ? 'delisted' : null, sourceId, decidedBy: null });

/** A source as the fixture needs it: its kind and the shape of the ids it knows a place by. */
interface Source { id: number; kindId: number; scheme: string }

async function sourceOf(name: string): Promise<Source> {
  const { rows } = await pool.query<Source>(
    'SELECT id, kind_id AS "kindId", id_scheme AS scheme FROM experience_sources WHERE name = $1', [name]);
  return rows[0];
}

async function clear(): Promise<void> {
  await pool.query('DELETE FROM users WHERE uuid = $1', [TRAVELLER]);
  await pool.query(
    `DELETE FROM experiences WHERE id = ANY($1::int[])
        OR id IN (SELECT experience_id FROM source_records WHERE whole_id = ANY($1::int[]))`, [[...PLACES, EUSTON, HAGIA]]);
}

/** A place in one kind, published, placed in the region, with its standing, its listings and its standing in the kind. */
async function seed(
  id: number, source: Source, periods: SourcedPeriod[], listings: StoredListing[] = [],
  inKind: SourcedPeriod[] = [],
) {
  await pool.query(
    'INSERT INTO experiences (id, name, location) VALUES ($1, $2, ST_SetSRID(ST_MakePoint(10, 50), 4326))', [id, NAMES[id]]);
  const record = (await pool.query<{ id: number }>(
    `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at)
     VALUES ($1, $2, $3, $4, 'auto', NOW()) RETURNING id`,
    [id, source.kindId, source.id, source.scheme === 'wikidata' ? `Q${id}001` : `${id}`],
  )).rows[0].id;
  await inTransaction(async (client) => {
    const locked = await lockExperience(client, id);
    await writePlacePeriods(client, locked!.lock, 'stood', periods, { sourceId: source.id, decidedBy: null });
    await writePlacePeriods(client, locked!.lock, 'stood', inKind, { sourceId: source.id, decidedBy: null }, source.kindId);
    await writeListings(client, locked!.lock, record, listings);
  });
}

interface Read {
  list: string[];
  noLonger: string[];
  notYet: string[];
  total: number;
}

/** The region's list and its sections as of `year`, or today's, narrowed to the fixture's places. */
async function read(year?: number): Promise<Read> {
  const { list, notYet } = await readRegionList({
    regionId: region.id, includeChildren: false, limit: WHOLE_REGION_LIMIT, offset: 0, caller: undefined, year,
  });
  const ours = (rows: Array<{ id: number }>) => rows.filter(row => row.id in NAMES).map(row => NAMES[row.id]).sort();
  return { list: ours(list.experiences), noLonger: ours(list.noLonger), notYet: ours(notYet), total: list.total };
}

beforeAll(async () => {
  const { rows } = await pool.query<{ id: number; worldViewId: number; parentId: number | null }>(
    `SELECT id, world_view_id AS "worldViewId", parent_region_id AS "parentId" FROM regions ORDER BY id LIMIT 1`);
  region = rows[0];
});

beforeEach(async () => {
  await clear();
  const heritage = await sourceOf('UNESCO World Heritage Sites');
  const monuments = await sourceOf('Monuments & memorials');
  const worship = await sourceOf('Places of worship');
  await seed(LIVERPOOL, heritage, [], [listed(heritage.id, on(2004, 7, 2), on(2021, 7, 21))]);
  await seed(MACHU_PICCHU, heritage, [], [listed(heritage.id, on(1983, 12, 9))]);
  await seed(OPERA_HOUSE, heritage, [stood(on(1973, 10, 20))], [listed(heritage.id, on(2007, 6, 28))]);
  await seed(NELSON, monuments, [stood(on(1809), on(1966, 3, 8))]);
  await seed(SAVIOUR, worship, [stood(on(1883), on(1931, 12, 5)), stood(on(2000))]);
  await seed(ARCH, monuments, [stood(on(2001), on(2024))]);
  await seed(CASTLE, await sourceOf('Art Museums'), [stood(on(1598), on(1944)), stood(on(1971))], [], [stood(on(1984))]);
});

afterAll(async () => {
  await clear();
  await pool.end();
});

describe("a region's list as of a past year", () => {
  it('lists Liverpool in 2015 and in 2021, the year it was delisted, and under No longer listed in 2022 and today', async () => {
    for (const year of [2015, 2021]) {
      expect((await read(year)).list).toContain(NAMES[LIVERPOOL]);
    }
    for (const year of [2022, undefined]) {
      const answer = await read(year);
      expect(answer.list).not.toContain(NAMES[LIVERPOOL]);
      expect(answer.noLonger).toContain(NAMES[LIVERPOOL]);
    }
  });

  it('holds Machu Picchu under Not yet listed in 1980, and lists it from 1983', async () => {
    const in1980 = await read(1980);
    expect(in1980.notYet).toContain(NAMES[MACHU_PICCHU]);
    expect(in1980.list).not.toContain(NAMES[MACHU_PICCHU]);
    expect((await read(1983)).list).toContain(NAMES[MACHU_PICCHU]);
  });

  it('shows the Sydney Opera House nowhere in 1960, before it stood, and under Not yet listed in 1980', async () => {
    const in1960 = await read(1960);
    expect([...in1960.list, ...in1960.noLonger, ...in1960.notYet]).not.toContain(NAMES[OPERA_HOUSE]);
    expect((await read(1980)).notYet).toContain(NAMES[OPERA_HOUSE]);
  });

  it("lists Nelson's Pillar in 1960, and holds it under No longer there from 1967", async () => {
    expect((await read(1960)).list).toContain(NAMES[NELSON]);
    const in1967 = await read(1967);
    expect(in1967.list).not.toContain(NAMES[NELSON]);
    expect(in1967.noLonger).toContain(NAMES[NELSON]);
  });

  it('holds the Cathedral of Christ the Saviour under No longer there in 1980, and lists it again in 2000', async () => {
    const in1980 = await read(1980);
    expect(in1980.list).not.toContain(NAMES[SAVIOUR]);
    expect(in1980.noLonger).toContain(NAMES[SAVIOUR]);
    expect((await read(2000)).list).toContain(NAMES[SAVIOUR]);
  });

  it('lists the Arch of Reunification in 2019, and holds it under No longer there in 2025', async () => {
    expect((await read(2019)).list).toContain(NAMES[ARCH]);
    expect((await read(2025)).noLonger).toContain(NAMES[ARCH]);
  });

  it('shows the Royal Castle in Warsaw nowhere in 1950 or 1980, before it was an art museum, and lists it in 1990', async () => {
    for (const year of [1950, 1980]) {
      const answer = await read(year);
      expect([...answer.list, ...answer.noLonger, ...answer.notYet]).not.toContain(NAMES[CASTLE]);
    }
    expect((await read(1990)).list).toContain(NAMES[CASTLE]);
  });

  it('reads 1980 as the year it is: every place the list names then, each section beside it', async () => {
    expect(await read(1980)).toMatchObject({
      list: [],
      noLonger: [NAMES[NELSON], NAMES[SAVIOUR]].sort(),
      notYet: [NAMES[MACHU_PICCHU], NAMES[LIVERPOOL], NAMES[OPERA_HOUSE]].sort(),
    });
  });

  it('reads one kind as the whole list shows it, its count and its sections with it, in every year read (#3410)', async () => {
    const whole = (year?: number, kindId?: number, limit = WHOLE_REGION_LIMIT) => readRegionList({
      regionId: region.id, includeChildren: true, limit, offset: 0, caller: undefined, year, kindId,
    });
    for (const year of [1960, 1980, 2015, 2022, undefined]) {
      const every = await whole(year);
      const kinds = new Set([
        ...every.list.experiences.flatMap(row => row.kinds.map(kind => kind.kind_id)),
        ...[...every.list.noLonger, ...every.notYet].map(row => row.kind_id),
      ]);
      expect(kinds.size).toBeGreaterThan(1);
      for (const kindId of kinds) {
        const one = await whole(year, kindId);
        const shown = every.list.experiences.filter(row => row.kinds.some(kind => kind.kind_id === kindId));
        expect(one.list.experiences).toEqual(shown);
        expect(one.list.total).toBe(shown.length);
        expect(one.list.noLonger).toEqual(every.list.noLonger.filter(row => row.kind_id === kindId));
        expect(one.notYet).toEqual(every.notYet.filter(row => row.kind_id === kindId));
      }
    }
  });

  it("cuts one kind's list by that kind's own places, and counts them all", async () => {
    // Listed in 2015: Liverpool, Machu Picchu and Sydney are World Heritage; the Arch and others sort among them.
    const { kindId } = await sourceOf('UNESCO World Heritage Sites');
    const read2015 = async (limit: number) => (await readRegionList({
      regionId: region.id, includeChildren: false, limit, offset: 0, caller: undefined, year: 2015, kindId,
    })).list;
    const every = await read2015(WHOLE_REGION_LIMIT);
    const cut = await read2015(2);
    expect(every.total).toBeGreaterThanOrEqual(3);
    expect(cut.experiences).toEqual(every.experiences.slice(0, 2));
    expect(cut.total).toBe(every.total);
  });

  it("counts on the tree what the region's list holds, kind by kind, in every year read", async () => {
    for (const year of [1960, 1980, 2015, 2022, undefined]) {
      const { list } = await readRegionList({
        regionId: region.id, includeChildren: false, limit: WHOLE_REGION_LIMIT, offset: 0, caller: undefined, year,
      });
      const listedByKind: Record<number, number> = {};
      for (const row of list.experiences) listedByKind[row.kind_id] = (listedByKind[row.kind_id] ?? 0) + 1;
      const counts = await readRegionCounts(region.worldViewId, region.parentId ?? undefined, year);
      expect([year, counts.find(entry => entry.region_id === region.id)?.kind_counts]).toEqual([year, listedByKind]);
    }
  });
});

describe('a place whose dates do not settle the year (ADR-0217 decision 6)', () => {
  it('offers the Euston Arch, demolished in the 1960s, in every year of that decade, and holds it under No longer there after', async () => {
    const monuments = await sourceOf('Monuments & memorials');
    await seed(EUSTON, monuments, [stood(on(1837), inDecade(1960))]);

    // Its source says the 1960s and no closer: a trip of 1962 may have met it, so the list offers it.
    for (const year of [1951, 1962, 1969]) {
      const answer = await read(year);
      expect([year, answer.list.includes(NAMES[EUSTON]), answer.noLonger.includes(NAMES[EUSTON])]).toEqual([year, true, false]);
    }
    const in1970 = await read(1970);
    expect(in1970.list).not.toContain(NAMES[EUSTON]);
    expect(in1970.noLonger).toContain(NAMES[EUSTON]);
  });
});

describe('a place that is in no list for another reason than its dates (#3352)', () => {
  /** Every row the region answers as of `year`, or today: its list and each section of it. */
  const rows = async (year?: number) => {
    const { list, notYet } = await readRegionList({
      regionId: region.id, includeChildren: false, limit: WHOLE_REGION_LIMIT, offset: 0, caller: undefined, year,
    });
    return [...list.experiences, ...list.noLonger, ...notYet].map(row => row.id);
  };
  const counted = async (year?: number) => (await readRegionCounts(region.worldViewId, region.parentId ?? undefined, year))
    .find(entry => entry.region_id === region.id)?.kind_counts;

  it('shows the Cathedral of Christ the Saviour, crowded out today, in no list, count or section, today or as of a year', async () => {
    const worship = await sourceOf('Places of worship');
    expect([await rows(), await rows(1980), await rows(2005)].map(ids => ids.includes(SAVIOUR))).toEqual([true, true, true]);
    await pool.query(`UPDATE source_records SET crowding_pin = 'shadow' WHERE experience_id = $1`, [SAVIOUR]);
    for (const year of [1900, 1980, 2005, undefined]) {
      expect([year, (await rows(year)).includes(SAVIOUR), (await counted(year))?.[worship.kindId]]).toEqual([year, false, undefined]);
    }
  });

  it("shows a part of Liverpool in no list, count or section of its own, though it stands and is listed", async () => {
    const before = await Promise.all([2015, 2022, undefined].map(counted));
    await writeComponentLines(LIVERPOOL, [
      { name: 'Pier Head (past fixture)', ref: '1150-001', lon: 10, lat: 50, listedSince: 'with-site' },
      { name: 'Albert Dock (past fixture)', ref: '1150-002', lon: 10.01, lat: 50, listedSince: 'with-site' },
    ], { sourceId: (await sourceOf('UNESCO World Heritage Sites')).id, syncLogId: null }, {});
    const [{ part }] = (await pool.query<{ part: number }>('SELECT part_id AS part FROM experience_parts WHERE whole_id = $1 ORDER BY part_id', [LIVERPOOL])).rows;
    await pool.query(
      `INSERT INTO experience_regions (experience_id, region_id, assignment_type) VALUES ($1, $2, 'manual')
       ON CONFLICT (experience_id, region_id) DO UPDATE SET assignment_type = 'manual', listing = 'offered'`, [part, region.id]);
    for (const year of [2015, 2022, undefined]) {
      expect(await rows(year)).toContain(LIVERPOOL);
      expect(await rows(year)).not.toContain(part);
    }
    expect(await Promise.all([2015, 2022, undefined].map(counted))).toEqual(before);
  });

  it('reads today apart from the year it is in: a place that ended this year is gone today, and on the list of the year', async () => {
    const year = new Date().getFullYear();
    await seed(EUSTON, await sourceOf('Monuments & memorials'), [stood(on(1837), on(year))]);
    const [today, inYear] = [await read(), await read(year)];
    expect([today.list.includes(NAMES[EUSTON]), today.noLonger.includes(NAMES[EUSTON])]).toEqual([false, true]);
    expect([inYear.list.includes(NAMES[EUSTON]), inYear.noLonger.includes(NAMES[EUSTON])]).toEqual([true, false]);
  });
});

describe("a place's marks on a list as of a past year (#3254, ADR-0274 decision 5)", () => {
  it('marks Hagia Sophia "Not in worship since 1935" as of 1950, and not today, a mosque since 2020', async () => {
    const worship = await sourceOf('Places of worship');
    await seed(HAGIA, worship, [stood(on(537))]);
    await inTransaction(async (client) => {
      const locked = await lockExperience(client, HAGIA);
      await writeConditions(client, locked!.lock, PLACE_SECULAR, [
        { from: on(1935), ended: true, until: on(2020, 7, 24), ending: null, what: null },
      ], { sourceId: worship.id, decidedBy: null });
    });
    const rowOf = async (year?: number) => (await readRegionList({
      regionId: region.id, includeChildren: false, limit: WHOLE_REGION_LIMIT, offset: 0, caller: undefined, year,
    })).list.experiences.find(row => row.id === HAGIA);
    expect((await rowOf(1950))?.secular?.since).toMatchObject({ year: 1935 });
    const today = await rowOf();
    expect(today).toBeDefined();
    expect(today?.secular).toBeUndefined();
  });

  /** What the danger badge of a site on the fixture's list is drawn from, as of `year` or today, after its stays are written. */
  async function badgesOf(id: number, stays: Array<{ from: SourcedDate; until: SourcedDate | null }>) {
    const heritage = await sourceOf('UNESCO World Heritage Sites');
    const record = (await pool.query<{ id: number }>(
      'SELECT id FROM source_records WHERE experience_id = $1 AND kind_id = $2', [id, heritage.kindId])).rows[0].id;
    await inTransaction(async (client) => {
      const locked = await lockExperience(client, id);
      await writeDangerStays(client, locked!.lock, record, stays.map(({ from, until }) =>
        ({ from, ended: until !== null, until, sourceId: heritage.id, decidedBy: null })));
    });
    return async (year?: number) => {
      const { list } = await readRegionList({
        regionId: region.id, includeChildren: false, limit: WHOLE_REGION_LIMIT, offset: 0, caller: undefined, year,
      });
      const row = [...list.experiences, ...list.noLonger].find(one => one.id === id);
      expect(row).toBeDefined();
      return { in_danger: row!.in_danger, danger_since: row!.danger_since };
    };
  }
  const NO_BADGE = { in_danger: false, danger_since: null };

  it('badges a site in danger from 2013, as Aleppo is, today and as of 2013, and not as of 1995', async () => {
    const badge = await badgesOf(MACHU_PICCHU, [{ from: on(2013), until: null }]);
    expect(await badge()).toEqual({ in_danger: true, danger_since: 2013 });
    expect(await badge(2013)).toEqual({ in_danger: true, danger_since: 2013 });
    expect(await badge(1995)).toEqual(NO_BADGE);
  });

  it('badges a site in danger from 1991 to 1998, as Dubrovnik was, as of 1995, and not as of 2005 or today', async () => {
    const badge = await badgesOf(MACHU_PICCHU, [{ from: on(1991), until: on(1998) }]);
    expect(await badge(1995)).toEqual({ in_danger: true, danger_since: 1991 });
    expect(await badge(2005)).toEqual(NO_BADGE);
    expect(await badge()).toEqual(NO_BADGE);
  });

  it('dates the badge by the stay begun last, where a year meets two', async () => {
    const badge = await badgesOf(MACHU_PICCHU, [{ from: on(1992), until: on(2004) }, { from: on(2004), until: on(2011) }]);
    expect(await badge(2004)).toEqual({ in_danger: true, danger_since: 2004 });
    expect(await badge(2000)).toEqual({ in_danger: true, danger_since: 1992 });
  });

  it('badges Liverpool, in danger from 2012 until its delisting in 2021, as of 2015, and not once it had left the list', async () => {
    const badge = await badgesOf(LIVERPOOL, [{ from: on(2012), until: on(2021) }]);
    expect(await badge(2015)).toEqual({ in_danger: true, danger_since: 2012 });
    expect(await badge(2022)).toEqual(NO_BADGE);
  });
});

describe('a tick on a place that left its list (R16)', () => {
  it('ticks Liverpool under No longer listed as any place, offering a date and asking no other question', async () => {
    const user = (await pool.query<{ id: number }>(
      `INSERT INTO users (uuid, display_name, role) VALUES ($1, 'A traveller', 'user') RETURNING id`, [TRAVELLER],
    )).rows[0].id;
    const caller = { id: user, role: 'user' } as Express.User;
    expect((await read(2023)).noLonger).toContain(NAMES[LIVERPOOL]);

    const ticked = await markVisited({ params: { experienceId: LIVERPOOL }, body: {}, caller });

    // The ordinary answer: the place, for the line that offers a date, and nothing that waits on one.
    expect(ticked.ticked).toEqual([expect.objectContaining({ visitOf: { of: 'place', id: LIVERPOOL } })]);
    const visits = await pool.query<{ trips: number }>(
      `SELECT (SELECT count(*)::int FROM user_visit_trips t WHERE t.visit_id = v.id) AS trips
         FROM user_visits v WHERE v.user_id = $1 AND v.experience_id = $2`, [user, LIVERPOOL]);
    expect(visits.rows).toEqual([{ trips: 0 }]);
    // A trip after its delisting is held to what stood, never to the list: 2023 is saved as 2015 is.
    for (const year of [2015, 2023]) {
      const saved = await addTrip({ params: { experienceId: LIVERPOOL }, body: { year, month: null, day: null }, caller });
      expect(saved.trip.year).toBe(year);
    }
  });
});

describe('the standing of a place on a past day', () => {
  it('is one answer for a list and for a dated trip, trip_misfit(), for every year and place', async () => {
    // Beside the fixture's: an end known to its decade, a start not known, and neither end known.
    const monuments = await sourceOf('Monuments & memorials');
    await seed(EUSTON, monuments, [stood(on(1837), inDecade(1960))]);
    await seed(HAGIA, monuments, [{ ...stood(on(537), on(1931)), from: null }]);
    const undated = LIVERPOOL;
    await inTransaction(async (client) => {
      const locked = await lockExperience(client, undated);
      await writePlacePeriods(client, locked!.lock, 'stood', [{ from: null, ended: true, until: null, ending: 'demolished', what: null }],
        { sourceId: monuments.id, decidedBy: null });
    });
    const ids = [...PLACES, EUSTON, HAGIA];
    const answers = async (days: PastDays) => (await pool.query<{ id: number; year: number; list: boolean; trip: boolean }>(
      `SELECT e.id, y.year, ${placeStandsSql('e', days)} AS list, trip_misfit(e.id, NULL, NULL, ${days.first}, ${days.last}) IS NULL AS trip
         FROM experiences e CROSS JOIN generate_series(1800, 2027) AS y(year)
        WHERE e.id = ANY($1::int[])`, [ids],
    )).rows;
    for (const days of [yearDaysSql('y.year'), { first: 'day_index(y.year, 3, 8)', last: 'day_index(y.year, 3, 8)' }]) {
      const rows = await answers(days);
      expect(rows).toHaveLength(ids.length * 228);
      expect(rows.filter(row => row.list !== row.trip)).toEqual([]);
      expect(new Set(rows.map(row => row.list))).toEqual(new Set([true, false]));
      expect(rows.filter(row => row.id === undated && !row.list)).toEqual([]);
    }
  });
});
