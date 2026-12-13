import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { WHOLE_REGION_LIMIT } from '@tyr/shared/catalogue';
import { inTransaction, pool } from './index.js';
import { lockExperience } from './experienceWriter.js';
import { writeRecordViews, type ViewRole } from './recordGeometryWriter.js';
import { writePlacePeriods, type SourcedDate, type SourcedPeriod } from './placePeriodsWriter.js';
import { assignRegionsForExperiences } from '../services/sync/regionAssignmentService.js';
import { assignExperienceToRegion } from '../controllers/experience/curationRegionController.js';
import { readRegionList } from '../controllers/experience/experienceQueryController.js';
import { addPart, takeOutPart } from '../controllers/experience/partRecordController.js';
import { placeTimeOf, placeTimeSql } from '../controllers/experience/placeTime.js';
import type { PlaceTime } from '../api/responses/experiences.js';

/**
 * The schema holds a catalogue beyond a point (#2458, ADR-0217, ADR-0218,
 * ADR-0219 decision 7), against PostgreSQL: what a festival, a dish and a
 * place with a gap in its lifetime are stored as, written through the writers
 * that exist and read back as a reader reads them.
 *
 * - The Gion Matsuri in Kyoto, held from 1 to 31 July 2026, at Yasaka Shrine:
 *   a place in a kind of festivals, standing at the shrine's coordinate, with
 *   its occurrence as a period that says held. Its relation to the shrine
 *   (held_at, the P276 Wikidata gives) has no writer yet and is written here
 *   by SQL; no reader reads it yet, nor the held period (ADR-0217 decision 9).
 * - Thieboudienne, in a kind of regional food: a record of shape none, with no
 *   coordinate and no pin, placed by hand in the Wikivoyage Senegal and listed
 *   in the Administrative Senegal and Africa above it by the regions' bricks
 *   (basis named).
 * - The Cathedral of Christ the Saviour in Moscow, which stood from 1883 until
 *   it was blown up on 5 December 1931 and stands again since 2000: two
 *   standing periods with a gap, which a list as of 1950 reads as no longer
 *   there.
 * - The Canal du Midi, a line along its own line from Toulouse to the Étang de
 *   Thau with its two sections, and Museum Island in Berlin, a whole with its
 *   own outline and no point, holding the Altes Museum and the Pergamon
 *   Museum: each the same shape whichever came first, its line or outline or
 *   its parts, with no curator's pin (ADR-0255). A section has no writer yet
 *   (its part role and its length): its record is written here by SQL. The
 *   line and the outline are written by the source views' writer, the museums
 *   by the curator's *Add a part*.
 * - The Town Hall and Roland on the Marketplace of Bremen, a whole of points,
 *   which a part 17 km off makes shown by its parts, and an area again once a
 *   curator takes that part out.
 * - Hadrian's Wall in the Frontiers of the Roman Empire, a World Heritage site
 *   of listed components, which stays shown by its forts when it gains a line
 *   of its own: the list's rule stands over the line's.
 *
 * The festivals and regional food kinds are not seeded yet (#1676, #1677):
 * the fixture adds each with a source of its own, as data, under names of its
 * own. Two world views of the fixture's own share the division of Senegal, as
 * the Administrative and the Wikivoyage views do; the Administrative one also
 * holds a Kyoto and a Moscow drawn as boxes around the two cities. Every row
 * is deleted before and after; the dependants cascade.
 */

const ADMIN = 99790;
const VOYAGE = 99791;
const D = { AFRICA: 99770, SENEGAL: 99771 };
const A = { AFRICA: 99760, SENEGAL: 99761, JAPAN: 99762, KYOTO: 99763, RUSSIA: 99764, MOSCOW: 99765 };
const V = { AFRICA: 99766, WEST: 99767, SENEGAL: 99768 };
const GION = 99780;
const YASAKA = 99781;
const THIEBOUDIENNE = 99782;
const SAVIOUR = 99783;
/** Each whole twice, built in one order and in the other, with parts of its own. */
const CANAL = { LINE_FIRST: 99740, SECTIONS_FIRST: 99741 };
const SECTIONS = { [CANAL.LINE_FIRST]: [99742, 99743], [CANAL.SECTIONS_FIRST]: [99744, 99745] };
const ISLAND = { OUTLINE_FIRST: 99746, PARTS_FIRST: 99747, UNDER_THE_OLD_RULE: 99748 };
const MUSEUMS = { [ISLAND.OUTLINE_FIRST]: [99749, 99750], [ISLAND.PARTS_FIRST]: [99751, 99752], [ISLAND.UNDER_THE_OLD_RULE]: [99753, 99754] };
const MARKET = 99755;
const ROLAND = 99756;
const TOWN_HALL = 99757;
const VEGESACK = 99758;
const FRONTIERS = 99730;
const FORTS = [99731, 99732];
const PLACES = [
  GION, YASAKA, THIEBOUDIENNE, SAVIOUR, ...Object.values(CANAL), ...Object.values(SECTIONS).flat(),
  ...Object.values(ISLAND), ...Object.values(MUSEUMS).flat(), MARKET, ROLAND, TOWN_HALL, VEGESACK, FRONTIERS, ...FORTS,
];
const CURATOR = '00000000-0000-4000-8000-000000099780';
const FESTIVALS = 'Festivals (fixture 99780)';
const REGIONAL_FOOD = 'Regional food (fixture 99780)';
const KINDS = [FESTIVALS, REGIONAL_FOOD];

const box = (w: number, s: number, e: number, n: number) => `ST_Multi(ST_MakeEnvelope(${w}, ${s}, ${e}, ${n}, 4326))`;
/** The Canal du Midi drawn through Toulouse, the Seuil de Naurouze, Castelnaudary, Carcassonne and Béziers to the Étang de Thau. */
const CANAL_LINE = `ST_SetSRID(ST_GeomFromText('LINESTRING(1.4185 43.6115, 1.8133 43.3633, 1.953 43.317, 2.353 43.217, 3.2122 43.3394, 3.5525 43.3389)'), 4326)`;
/** The museums' half of Museum Island, between the Spree and the Kupfergraben. */
const ISLAND_OUTLINE = `ST_SetSRID(ST_GeomFromText('POLYGON((13.3940 52.5225, 13.3965 52.5230, 13.4000 52.5190, 13.3990 52.5175, 13.3960 52.5185, 13.3940 52.5225))'), 4326)`;
const item = (id: number) => `Q${id}001`;

const on = (year: number, month: number | null = null, day: number | null = null): SourcedDate =>
  ({ year, month, day, span: null, circa: false, property: null, statement: null });
const period = (from: SourcedDate, until: SourcedDate | null, ending: SourcedPeriod['ending'] = null): SourcedPeriod =>
  ({ from, ended: until !== null, until, ending, what: null });

/** A source as the fixture needs it: its id and the kind it fills. */
interface Source { id: number; kindId: number }

let festivals: Source;
let regionalFood: Source;
let worship: Source;
let caller: Express.User;

async function clear(): Promise<void> {
  await pool.query('DELETE FROM experience_curation_log WHERE experience_id = ANY($1::int[])', [PLACES]);
  await pool.query('DELETE FROM experiences WHERE id = ANY($1::int[])', [PLACES]);
  await pool.query('DELETE FROM regions WHERE world_view_id = ANY($1::int[])', [[ADMIN, VOYAGE]]);
  await pool.query('DELETE FROM world_views WHERE id = ANY($1::int[])', [[ADMIN, VOYAGE]]);
  await pool.query('DELETE FROM administrative_divisions WHERE id = ANY($1::int[])', [Object.values(D)]);
  await pool.query('DELETE FROM experience_sources WHERE name = ANY($1::text[])', [KINDS]);
  await pool.query('DELETE FROM experience_kinds WHERE name = ANY($1::text[])', [KINDS]);
  await pool.query('DELETE FROM users WHERE uuid = $1', [CURATOR]);
}

/** A kind the catalogue does not seed yet, with the one source that fills it, its ids Wikidata items. */
async function kind(name: string): Promise<Source> {
  const kindId = (await pool.query<{ id: number }>(
    'INSERT INTO experience_kinds (name) VALUES ($1) RETURNING id', [name],
  )).rows[0].id;
  const id = (await pool.query<{ id: number }>(
    `INSERT INTO experience_sources (name, kind_id, id_scheme) VALUES ($1, $2, 'wikidata') RETURNING id`, [name, kindId],
  )).rows[0].id;
  return { id, kindId };
}

async function seeded(name: string): Promise<Source> {
  return (await pool.query<Source>(
    'SELECT id, kind_id AS "kindId" FROM experience_sources WHERE name = $1', [name],
  )).rows[0];
}

/** A place offered in a kind, at a coordinate or at none, its record reporting the same. */
async function place(id: number, name: string, source: Source, at: [number, number] | null): Promise<void> {
  const [lon, lat] = at ?? [null, null];
  await pool.query(
    `INSERT INTO experiences (id, name, location)
     VALUES ($1, $2, CASE WHEN $3::float8 IS NULL THEN NULL ELSE ST_SetSRID(ST_MakePoint($3, $4), 4326) END)`,
    [id, name, lon, lat],
  );
  await pool.query(
    `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at, reported_location)
     VALUES ($1, $2, $3, $4, 'auto', NOW(),
             CASE WHEN $5::float8 IS NULL THEN NULL ELSE ST_SetSRID(ST_MakePoint($5, $6), 4326) END)`,
    [id, source.kindId, source.id, item(id), lon, lat],
  );
}

async function regions(view: number, rows: Array<[number, string, number | null, number[], string | null]>): Promise<void> {
  for (const [id, name, parent, members, geom] of rows) {
    await pool.query(
      `INSERT INTO regions (id, world_view_id, name, parent_region_id, is_leaf, geom)
       VALUES ($1, $2, $3, $4, $5, ${geom ?? 'NULL'})`,
      [id, view, name, parent, geom !== null],
    );
    for (const division of members) {
      await pool.query('INSERT INTO region_members (region_id, division_id) VALUES ($1, $2)', [id, division]);
    }
  }
}

/** The place's periods that say `says`, written under its lock as a run writes them. */
const periods = (id: number, says: 'stood' | 'held', list: SourcedPeriod[], sourceId: number) =>
  inTransaction(async (client) => {
    const locked = await lockExperience(client, id);
    await writePlacePeriods(client, locked!.lock, says, list, { sourceId, decidedBy: null });
  });

/** The fixture's places a region's own list offers a reader, today or as of `year`, with each one's kinds. */
async function listed(regionId: number, year?: number): Promise<{ list: Record<number, string[]>; noLonger: number[] }> {
  const { list } = await readRegionList({
    regionId, includeChildren: false, limit: WHOLE_REGION_LIMIT, offset: 0, caller: undefined, year,
  });
  const ours = list.experiences.filter(row => PLACES.includes(row.id));
  return {
    list: Object.fromEntries(ours.map(row => [row.id, ((row.kinds ?? []) as Array<{ kind_name: string }>).map(k => k.kind_name)])),
    noLonger: list.noLonger.map(row => row.id).filter(id => PLACES.includes(id)),
  };
}

const ground = async (id: number) => (await pool.query<{ shape: string; pinned: boolean; located: boolean }>(
  'SELECT shape, pin IS NOT NULL AS pinned, location IS NOT NULL AS located FROM experiences WHERE id = $1', [id],
)).rows[0];

/** The shape, whether a curator pinned it, and the pin, as text: what two orders are compared by. */
const settled = async (id: number) => (await pool.query<{ shape: string; by_curator: boolean; pin: string | null }>(
  'SELECT shape, shape_pinned_by IS NOT NULL AS by_curator, ST_AsText(pin) AS pin FROM experiences WHERE id = $1', [id],
)).rows[0];

/** A place of no kind, a part to be, standing at its coordinate. */
const standing = (id: number, name: string, [lon, lat]: [number, number]) => pool.query(
  'INSERT INTO experiences (id, name, location) VALUES ($1, $2, ST_SetSRID(ST_MakePoint($3, $4), 4326))', [id, name, lon, lat],
);

/** The place's kind record's own outline or line, as a run's read of OpenStreetMap writes it. */
async function view(id: number, role: ViewRole, geom: string): Promise<void> {
  await writeRecordViews(pool, {
    role,
    viewsSql: `SELECT r.id AS record_id, ${geom} AS geom, ARRAY['relation/${id}'] AS object_refs, NULL::text AS tag_read
                 FROM source_records r WHERE r.experience_id = $1 AND r.kind_id IS NOT NULL`,
    ownedSql: 'SELECT r.id FROM source_records r WHERE r.experience_id = $1 AND r.kind_id IS NOT NULL',
    params: [id],
    door: 'local',
    readAt: new Date(),
  });
}

/** A curator makes `part` a part of `whole` from the whole's card, told it may make the whole shown by its parts. */
const partOf = (whole: number, part: number) =>
  addPart({ params: { id: whole }, body: { partId: part, makesWhole: true }, caller });

/**
 * The canal's sections, each a part of it of the role section with its
 * length: no writer gives either yet, so the curator's records are written by
 * SQL, admitted as the curator's *Add a part* admits them.
 */
async function sections(canal: number): Promise<void> {
  const [west, east] = SECTIONS[canal];
  await standing(west, 'Canal du Midi, Toulouse to the Seuil de Naurouze', [1.62, 43.47]);
  await standing(east, 'Canal du Midi, the Seuil de Naurouze to the Étang de Thau', [2.353, 43.217]);
  await pool.query(
    `INSERT INTO source_records (experience_id, whole_id, source_id, external_id, admission, curation_state, published_at,
                                 part_role, reported_length_m)
     SELECT s.part, $1::int, s.source_id, 'curator-' || $2::int || '-' || s.part, 'admitted', 'verified', NOW(), 'section', s.metres
       FROM (SELECT unnest($3::int[]) AS part, unnest($4::int[]) AS metres,
                    (SELECT id FROM experience_sources WHERE id_scheme = 'curator') AS source_id) s`,
    [canal, caller.id, [west, east], [52000, 188000]],
  );
}

/** Museum Island's two museums, made its parts by a curator. */
async function museums(island: number): Promise<void> {
  const [altes, pergamon] = MUSEUMS[island];
  await standing(altes, 'Altes Museum', [13.3985, 52.5195]);
  await standing(pergamon, 'Pergamon Museum', [13.3967, 52.5212]);
  await partOf(island, altes);
  await partOf(island, pergamon);
}

beforeAll(async () => {
  await clear();
  festivals = await kind(FESTIVALS);
  regionalFood = await kind(REGIONAL_FOOD);
  worship = await seeded('Places of worship');
  const user = await pool.query<{ id: number }>(
    `INSERT INTO users (uuid, display_name, role) VALUES ($1, 'A curator', 'admin') RETURNING id`, [CURATOR],
  );
  caller = { id: user.rows[0].id, role: 'admin' } as Express.User;

  await pool.query(`
    INSERT INTO administrative_divisions (id, name, parent_id, geom) VALUES
      (${D.AFRICA}, 'Africa', NULL, ${box(-20, 10, 10, 20)}),
      (${D.SENEGAL}, 'Senegal', ${D.AFRICA}, ${box(-17.5, 12.3, -11.3, 16.7)})`);
  await pool.query(
    `INSERT INTO world_views (id, name, is_default) VALUES ($1, 'Administrative fixture', false), ($2, 'Wikivoyage fixture', false)`,
    [ADMIN, VOYAGE],
  );
  await regions(ADMIN, [
    [A.AFRICA, 'Africa', null, [], null], [A.SENEGAL, 'Senegal', A.AFRICA, [D.SENEGAL], null],
    [A.JAPAN, 'Japan', null, [], null], [A.KYOTO, 'Kyoto', A.JAPAN, [], box(135.55, 34.85, 135.95, 35.3)],
    [A.RUSSIA, 'Russia', null, [], null], [A.MOSCOW, 'Moscow', A.RUSSIA, [], box(37.3, 55.5, 37.95, 55.95)],
  ]);
  await regions(VOYAGE, [
    [V.AFRICA, 'Africa', null, [], null], [V.WEST, 'West Africa', V.AFRICA, [], null],
    [V.SENEGAL, 'Senegal', V.WEST, [D.SENEGAL], null],
  ]);

  // The Gion Matsuri and the shrine it is held at, at the shrine's gate on Shijō-dōri.
  await place(GION, 'Gion Matsuri', festivals, [135.7785, 35.0036]);
  await place(YASAKA, 'Yasaka Shrine', worship, [135.7785, 35.0036]);
  await periods(GION, 'held', [period(on(2026, 7, 1), on(2026, 7, 31))], festivals.id);
  // held_at has no writer yet: the statement Wikidata gives (P276, location) written as its pass would write it.
  await pool.query(
    `INSERT INTO experience_relations (from_id, to_id, relation, state, source_id, statement_property)
     VALUES ($1, $2, 'held_at', 'standing', $3, 'P276')`,
    [GION, YASAKA, festivals.id],
  );

  await place(THIEBOUDIENNE, 'Thieboudienne', regionalFood, null);

  await place(SAVIOUR, 'Cathedral of Christ the Saviour', worship, [37.6055, 55.7447]);
  await periods(SAVIOUR, 'stood', [
    period(on(1883), on(1931, 12, 5), 'destroyed'),
    period(on(2000), null),
  ], worship.id);

  // The Canal du Midi at Castelnaudary, on its line; Museum Island with no point of its own.
  const bridges = await seeded('Bridges & engineering marvels');
  for (const canal of Object.values(CANAL)) await place(canal, 'Canal du Midi', bridges, [1.953, 43.317]);
  const museumsKind = await seeded('Art Museums');
  for (const island of Object.values(ISLAND)) await place(island, 'Museum Island', museumsKind, null);
  await place(MARKET, 'Town Hall and Roland on the Marketplace of Bremen', await seeded('Monuments & memorials'), [8.8072, 53.0758]);

  await assignRegionsForExperiences([GION, YASAKA, SAVIOUR], ADMIN);
  await assignExperienceToRegion({
    params: { id: THIEBOUDIENNE }, body: { regionId: V.SENEGAL, reasonCode: 'missing-from-rule' }, caller,
  });
});

afterAll(async () => {
  await clear();
  await pool.end();
});

describe('a festival with its 2026 dates', () => {
  it('holds the Gion Matsuri at the coordinate of Yasaka Shrine, in Kyoto, in the festivals kind', async () => {
    expect(await ground(GION)).toEqual({ shape: 'point', pinned: true, located: true });
    expect((await listed(A.KYOTO)).list).toEqual({ [GION]: [FESTIVALS], [YASAKA]: ['Places of worship'] });
  });

  it('holds 1 to 31 July 2026 as a period that says held, read as of a day of it and not of a day after', async () => {
    const held = await pool.query<{ from_month: number; from_day: number; until_month: number; until_day: number; on_17_july: boolean; on_15_august: boolean }>(
      `SELECT from_month, from_day, until_month, until_day,
              period_meets(from_first, ended, until_last, date_first(2026, 7::smallint, 17::smallint, NULL),
                           date_last(2026, 7::smallint, 17::smallint, NULL)) AS on_17_july,
              period_meets(from_first, ended, until_last, date_first(2026, 8::smallint, 15::smallint, NULL),
                           date_last(2026, 8::smallint, 15::smallint, NULL)) AS on_15_august
         FROM place_periods WHERE experience_id = $1 AND says = 'held' AND from_year = 2026`,
      [GION],
    );
    expect(held.rows).toEqual([
      { from_month: 7, from_day: 1, until_month: 7, until_day: 31, on_17_july: true, on_15_august: false },
    ]);
  });

  it('keeps the festival standing: an occurrence that ended is no end of the place', async () => {
    const standing = await pool.query<{ stands_today: boolean; gone: boolean }>(
      'SELECT stands_today, gone FROM experiences WHERE id = $1', [GION],
    );
    expect(standing.rows[0]).toEqual({ stands_today: true, gone: false });
  });

  it('holds that it is held at Yasaka Shrine', async () => {
    const relation = await pool.query<{ to_id: number; relation: string; state: string }>(
      'SELECT to_id, relation, state FROM experience_relations WHERE from_id = $1', [GION],
    );
    expect(relation.rows).toEqual([{ to_id: YASAKA, relation: 'held_at', state: 'standing' }]);
  });
});

describe('a dish placed in a region in every world view', () => {
  it('holds Thieboudienne as a record of shape none, with no coordinate and no pin', async () => {
    expect(await ground(THIEBOUDIENNE)).toEqual({ shape: 'none', pinned: false, located: false });
  });

  it('lists it in the Wikivoyage Senegal it was placed in, under regional food', async () => {
    expect((await listed(V.SENEGAL)).list).toEqual({ [THIEBOUDIENNE]: [REGIONAL_FOOD] });
  });

  it('lists it in the Administrative Senegal and Africa above it, by the division the two Senegals share', async () => {
    expect((await listed(A.SENEGAL)).list).toEqual({ [THIEBOUDIENNE]: [REGIONAL_FOOD] });
    expect((await listed(A.AFRICA)).list).toEqual({ [THIEBOUDIENNE]: [REGIONAL_FOOD] });
  });
});

describe("the gap in the Cathedral of Christ the Saviour's lifetime", () => {
  it('holds two standing periods, the first ended by its destruction on 5 December 1931, the second open', async () => {
    const card = await pool.query<{ time: PlaceTime }>(
      `SELECT ${placeTimeSql('e')} AS time FROM experiences e WHERE e.id = $1`, [SAVIOUR],
    );
    const { stood } = placeTimeOf(card.rows[0].time);
    expect(stood.map(p => [p.from?.year, p.ended, p.until?.year, p.until?.month, p.until?.day, p.ending])).toEqual([
      [1883, true, 1931, 12, 5, 'destroyed'],
      [2000, false, undefined, undefined, undefined, null],
    ]);
  });

  it('stands today and is not gone', async () => {
    const standing = await pool.query<{ stands_today: boolean; gone: boolean }>(
      'SELECT stands_today, gone FROM experiences WHERE id = $1', [SAVIOUR],
    );
    expect(standing.rows[0]).toEqual({ stands_today: true, gone: false });
  });

  it("lists it in Moscow as of 1900 and today, and as no longer there as of 1950, inside the gap", async () => {
    expect((await listed(A.MOSCOW, 1900)).list).toEqual({ [SAVIOUR]: ['Places of worship'] });
    const in1950 = await listed(A.MOSCOW, 1950);
    expect(in1950.list).toEqual({});
    expect(in1950.noLonger).toEqual([SAVIOUR]);
    expect((await listed(A.MOSCOW)).list).toEqual({ [SAVIOUR]: ['Places of worship'] });
  });
});

describe('the Canal du Midi as a line with its sections, and a whole with an outline and no point (ADR-0255)', () => {
  it('holds the canal as a line along its own line with its two sections, whichever came first, with no pin of a curator', async () => {
    await view(CANAL.LINE_FIRST, 'line', CANAL_LINE);
    // Its line alone, with no type that makes it a line, is a drawing beside its point.
    expect(await ground(CANAL.LINE_FIRST)).toEqual({ shape: 'point', pinned: true, located: true });
    await sections(CANAL.LINE_FIRST);

    await sections(CANAL.SECTIONS_FIRST);
    // Its sections alone, Toulouse and Carcassonne 75 km apart, make it shown by its parts.
    expect(await ground(CANAL.SECTIONS_FIRST)).toEqual({ shape: 'none', pinned: false, located: false });
    await view(CANAL.SECTIONS_FIRST, 'line', CANAL_LINE);

    const lineFirst = await settled(CANAL.LINE_FIRST);
    expect(lineFirst).toMatchObject({ shape: 'line', by_curator: false });
    expect(lineFirst.pin).not.toBeNull();
    expect(await settled(CANAL.SECTIONS_FIRST)).toEqual(lineFirst);
    const held = await pool.query<{ part_role: string; reported_length_m: number }>(
      `SELECT part_role, reported_length_m FROM source_records WHERE whole_id = $1 ORDER BY experience_id`, [CANAL.LINE_FIRST],
    );
    expect(held.rows).toEqual([
      { part_role: 'section', reported_length_m: 52000 }, { part_role: 'section', reported_length_m: 188000 },
    ]);
  });

  it('holds Museum Island as an area on its own outline, whichever came first, with no point and no pin of a curator', async () => {
    await view(ISLAND.OUTLINE_FIRST, 'outline', ISLAND_OUTLINE);
    expect(await ground(ISLAND.OUTLINE_FIRST)).toEqual({ shape: 'area', pinned: true, located: false });
    await museums(ISLAND.OUTLINE_FIRST);

    await museums(ISLAND.PARTS_FIRST);
    // Its museums alone, with no point of its own to stand an area at, make it shown by its parts.
    expect(await ground(ISLAND.PARTS_FIRST)).toEqual({ shape: 'none', pinned: false, located: false });
    await view(ISLAND.PARTS_FIRST, 'outline', ISLAND_OUTLINE);

    const outlineFirst = await settled(ISLAND.OUTLINE_FIRST);
    expect(outlineFirst).toMatchObject({ shape: 'area', by_curator: false });
    expect(await settled(ISLAND.PARTS_FIRST)).toEqual(outlineFirst);
    expect(await ground(ISLAND.PARTS_FIRST)).toEqual({ shape: 'area', pinned: true, located: false });
  });

  it('would keep the parts-first island shown by its parts under a rule that kept the shape it held', async () => {
    // The rule as it stood before ADR-0255, its one arm put back for this transaction alone: a
    // place with parts whose shape the parts, an outline or a line decide keeps an area or a none.
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(`
        CREATE OR REPLACE FUNCTION default_shape(place integer, outline geometry, line geometry, point geometry,
                                                 stated text, pinned boolean) RETURNS text
        LANGUAGE sql STABLE AS $$
          SELECT CASE WHEN r.decided_by IN ('line', 'outline', 'parts') AND stated IN ('area', 'none')
                           AND EXISTS (SELECT 1 FROM experience_parts p WHERE p.whole_id = place)
                      THEN stated ELSE r.shape END
            FROM shape_rule(place, outline, line, point, stated, pinned) r
        $$`);
      const [altes, pergamon] = MUSEUMS[ISLAND.UNDER_THE_OLD_RULE];
      for (const [id, name, lon, lat] of [[altes, 'Altes Museum', 13.3985, 52.5195], [pergamon, 'Pergamon Museum', 13.3967, 52.5212]] as const) {
        await client.query(
          'INSERT INTO experiences (id, name, location) VALUES ($1, $2, ST_SetSRID(ST_MakePoint($3, $4), 4326))', [id, name, lon, lat],
        );
        await client.query(
          `INSERT INTO source_records (experience_id, whole_id, source_id, external_id, admission, curation_state, published_at)
           SELECT $1::int, $2::int, s.id, 'curator-' || $3::int || '-' || $1::int, 'admitted', 'verified', NOW()
             FROM experience_sources s WHERE s.id_scheme = 'curator'`,
          [id, ISLAND.UNDER_THE_OLD_RULE, caller.id],
        );
      }
      await writeRecordViews(client, {
        role: 'outline',
        viewsSql: `SELECT r.id AS record_id, ${ISLAND_OUTLINE} AS geom, ARRAY['relation/1'] AS object_refs, NULL::text AS tag_read
                     FROM source_records r WHERE r.experience_id = $1 AND r.kind_id IS NOT NULL`,
        ownedSql: 'SELECT r.id FROM source_records r WHERE r.experience_id = $1 AND r.kind_id IS NOT NULL',
        params: [ISLAND.UNDER_THE_OLD_RULE],
        door: 'local',
        readAt: new Date(),
      });
      const shape = await client.query<{ shape: string; outlined: boolean }>(
        'SELECT shape, boundary IS NOT NULL AS outlined FROM experiences WHERE id = $1', [ISLAND.UNDER_THE_OLD_RULE],
      );
      expect(shape.rows[0]).toEqual({ shape: 'none', outlined: true });
    } finally {
      await client.query('ROLLBACK');
      client.release();
    }
  });
});

describe('a whole of points that gains a part far off, and loses it (ADR-0255)', () => {
  it('is an area with the Roland and the Town Hall, shown by its parts with Vegesack 17 km off, and an area again without it', async () => {
    await standing(ROLAND, 'Bremen Roland', [8.8075, 53.0757]);
    await standing(TOWN_HALL, 'Bremen City Hall', [8.8080, 53.0761]);
    await standing(VEGESACK, 'Vegesack harbour', [8.6283, 53.1706]);
    await partOf(MARKET, ROLAND);
    await partOf(MARKET, TOWN_HALL);
    const area = await settled(MARKET);
    expect(area).toEqual({ shape: 'area', by_curator: false, pin: 'POINT(8.8072 53.0758)' });

    await partOf(MARKET, VEGESACK);
    expect(await settled(MARKET)).toEqual({ shape: 'none', by_curator: false, pin: null });

    await takeOutPart({ params: { id: MARKET }, body: { partId: VEGESACK }, caller });
    expect(await settled(MARKET)).toEqual(area);
  });
});

describe('a World Heritage site of listed components that gains a line of its own (ADR-0255)', () => {
  it("keeps Hadrian's Wall shown by its forts, Birdoswald and Housesteads, when its line from Wallsend to Bowness arrives", async () => {
    await pool.query(
      `INSERT INTO experiences (id, name, location)
       VALUES ($1, 'Frontiers of the Roman Empire, Hadrian''s Wall', ST_SetSRID(ST_MakePoint(-2.3311, 55.0131), 4326))`,
      [FRONTIERS],
    );
    await pool.query(
      `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at, reported_location)
       SELECT $1::int, s.kind_id, s.id, $1::text, 'auto', NOW(), ST_SetSRID(ST_MakePoint(-2.3311, 55.0131), 4326)
         FROM experience_sources s WHERE s.id_scheme = 'whc-site'`,
      [FRONTIERS],
    );
    const [birdoswald, housesteads] = FORTS;
    await standing(birdoswald, 'Birdoswald Roman Fort', [-2.6029, 54.9893]);
    await standing(housesteads, 'Housesteads Roman Fort', [-2.3311, 55.0131]);
    // The list's components, each by its line's record in the site.
    await pool.query(
      `INSERT INTO source_records (experience_id, whole_id, source_id, external_id, curation_state, published_at)
       SELECT f.part, $1::int, s.id, $1::int || '-00' || f.n, 'auto', NOW()
         FROM unnest($2::int[]) WITH ORDINALITY AS f(part, n), experience_sources s WHERE s.id_scheme = 'whc-component'`,
      [FRONTIERS, FORTS],
    );
    expect(await settled(FRONTIERS)).toEqual({ shape: 'none', by_curator: false, pin: null });

    await view(FRONTIERS, 'line', `ST_SetSRID(ST_GeomFromText('LINESTRING(-1.5335 54.9882, -2.3311 55.0131, -2.6029 54.9893, -3.216 54.95)'), 4326)`);
    expect(await settled(FRONTIERS)).toEqual({ shape: 'none', by_curator: false, pin: null });
    const held = await pool.query<{ held: boolean }>('SELECT path IS NOT NULL AS held FROM experiences WHERE id = $1', [FRONTIERS]);
    expect(held.rows[0].held).toBe(true);
  });
});
