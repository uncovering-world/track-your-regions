import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SeriesQuestion } from '../../api/responses/seriesQuestion.js';
import { pool } from '../../db/index.js';
import { askSeriesQuestions } from '../../services/sync/seriesCandidates.js';
import { askedSql } from '../../services/sync/visit/visitSuggestions.js';
import { addPart, takeOutPart } from './partRecordController.js';
import { listPlaceParts } from './partRecordRead.js';
import { getSeriesCandidates } from './seriesAdditions.js';
import { answerSeriesQuestionRoute, takeBackSeriesAnswer } from './seriesAnswers.js';
import { querySeriesQuestions } from './seriesQuestions.js';

/**
 * The series check, its card, a curator's answer and its take-back (#2126),
 * against PostgreSQL and a Wikidata subset of the fixture's own.
 *
 * Modelled on the development catalogue of 2026-12-09: the Catacombs of Rome
 * (Archaeology), whose item names catacombs across the city as its parts, four
 * of them catalogue places; the Airlift Memorial in Berlin (Monuments &
 * memorials), a sculpture series of three memorials the catalogue holds none
 * of; Khajuraho in Places of worship, whose item the World Heritage site holds,
 * itself a whole; *Maman* (Public art), a whole of its casts; and Ostia, whose
 * parts lie within 2 km. Ids and items are the fixture's own, deleted before
 * and after.
 */

const CATACOMBS = 98801;
const CALLIXTUS = 98802;
const DOMITILLA = 98803;
const SEBASTIANO = 98804;
const PRISCILLA = 98805;
const AIRLIFT = 98806;
const KHAJURAHO_SITE = 98807;
const KHAJURAHO = 98808;
const KANDARIYA = 98809;
const MAMAN = 98810;
const MAMAN_CAST = 98811;
const OSTIA = 98812;
/** Three wholes over one another, to set the Catacombs fourth. */
const ABOVE = [98813, 98814, 98815];
const OSTIA_THEATRE = 98816;
const OSTIA_FORUM = 98817;
const DATELINE = 98818;
const MOON = 98819;
const POLAR = 98820;
const TAFFEH = 98821;
const TUNNEL = 98822;
const MEMBERS = [CALLIXTUS, DOMITILLA, SEBASTIANO, PRISCILLA];
const ALL = [CATACOMBS, ...MEMBERS, AIRLIFT, KHAJURAHO_SITE, KHAJURAHO, KANDARIYA, MAMAN, MAMAN_CAST, OSTIA, ...ABOVE, OSTIA_THEATRE, OSTIA_FORUM, DATELINE, MOON, POLAR, TAFFEH, TUNNEL];
const ADMIN = '00000000-0000-4000-8000-000000098801';

const item = (id: number) => `Q${id}`;
/** Parts the Wikidata items name that the catalogue holds no place for. */
const SANT_AGNESE = 'Q9880101';
const GENEROSA = 'Q9880102';
const AIRLIFT_PARTS = ['Q9880601', 'Q9880602', 'Q9880603'];
const OSTIA_PARTS = ['Q9881201', 'Q9881202', 'Q9881203'];
const DATELINE_PARTS = ['Q9881801', 'Q9881802', 'Q9881803'];
const MOON_PARTS = ['Q9881901', 'Q9881902'];
const POLAR_PARTS = ['Q9882001', 'Q9882002', 'Q9882003'];
/** A temple of Khajuraho and a cast of Maman the catalogue holds no place for. */
const JAVARI = 'Q9880801';
const MAMAN_TOKYO = 'Q9881001';
const SCULPTURE_SERIES = 'Q19479037';
/** Every item the fixture states anything about. */
const ITEMS = [...ALL.map(item), SANT_AGNESE, GENEROSA, ...AIRLIFT_PARTS, ...OSTIA_PARTS, ...DATELINE_PARTS, ...MOON_PARTS, ...POLAR_PARTS, JAVARI, MAMAN_TOKYO];

let adminId = 0;

async function clear(): Promise<void> {
  await pool.query('DELETE FROM experiences WHERE created_by IN (SELECT id FROM users WHERE uuid = $1)', [ADMIN]);
  await pool.query('DELETE FROM wikidata_labels WHERE id = ANY($1::text[])', [[SANT_AGNESE, GENEROSA]]);
  await pool.query('DELETE FROM experience_merges WHERE survivor_id = ANY($1::int[]) OR folded_id = ANY($1::int[])', [ALL]);
  await pool.query('UPDATE experiences SET merged_into_id = NULL WHERE id = ANY($1::int[])', [ALL]);
  await pool.query('DELETE FROM experiences WHERE id = ANY($1::int[])', [ALL]);
  await pool.query('DELETE FROM users WHERE uuid = $1', [ADMIN]);
  await pool.query('DELETE FROM wikidata_claims WHERE subject = ANY($1::text[])', [ITEMS]);
  await pool.query("DELETE FROM wikidata_labels WHERE id = $1 AND label = 'sculpture series (fixture)'", [SCULPTURE_SERIES]);
}

/** A place with its record in the kind its source fills, offered: a Wikidata item, or a World Heritage site holding one. */
const WORLD_HERITAGE = 'UNESCO World Heritage Sites';

async function place(id: number, name: string, source: string, lon: number, lat: number): Promise<void> {
  await pool.query('INSERT INTO experiences (id, name, location) VALUES ($1, $2, ST_SetSRID(ST_MakePoint($3, $4), 4326))', [id, name, lon, lat]);
  await pool.query(
    `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, wikidata_items, curation_state, published_at)
     SELECT $1::int, s.kind_id, s.id, CASE WHEN s.id_scheme = 'whc-site' THEN $1::int::text ELSE $3::text END,
            CASE WHEN s.id_scheme = 'whc-site' THEN ARRAY[$3::text] END, 'auto', NOW()
       FROM experience_sources s WHERE s.name = $2`,
    [id, source, source === WORLD_HERITAGE ? item(KHAJURAHO) : item(id)],
  );
}

/** A curator's record making `part` a part of `whole`, or keeping it out, as `setCuratorPartRecord` writes it. */
async function curatorPart(whole: number, part: number, admission: 'admitted' | 'refused' = 'admitted'): Promise<void> {
  await pool.query(
    `INSERT INTO source_records (experience_id, whole_id, source_id, external_id, admission, curated_fields, curation_state, published_at)
     VALUES ($1::int, $2::int, 11, 'curator-' || $2::int || '-' || $1::int, $3, ARRAY['admission']::varchar[], 'verified', NOW())`,
    [part, whole, admission],
  );
}

let statements = 0;
async function claim(
  subject: string, property: string, value: unknown, valueItem: string | null,
  { rank = 0, qualifiers = null }: { rank?: number; qualifiers?: Record<string, unknown> | null } = {},
): Promise<void> {
  statements += 1;
  await pool.query(
    'INSERT INTO wikidata_claims (subject, property, statement_id, rank, value_item, value, qualifiers) VALUES ($1, $2, $3, $4, $5, $6, $7)',
    [subject, property, `${subject}$fixture-${statements}`, rank, valueItem, JSON.stringify(value), qualifiers && JSON.stringify(qualifiers)],
  );
}
const hasPart = (whole: string, part: string) => claim(whole, 'P527', part, part);
const partOf = (part: string, whole: string) => claim(part, 'P361', whole, whole);
const located = (subject: string, lon: number, lat: number, ranked: { rank?: number; qualifiers?: Record<string, unknown> } = {}) =>
  claim(subject, 'P625', { latitude: lat, longitude: lon }, null, ranked);
/** A coordinate's end time (P582) or start time (P580), the year `year`, as the subset holds a qualifier. */
const time = (year: number) => [{ time: `+${year}-00-00T00:00:00Z`, precision: 9 }];

beforeEach(async () => {
  await clear();
  adminId = (await pool.query<{ id: number }>(
    "INSERT INTO users (uuid, display_name, role) VALUES ($1, 'An admin', 'admin') RETURNING id", [ADMIN],
  )).rows[0].id;
  // One pin in the city; the catacombs along the old roads, 8 km from Priscilla to San Sebastiano.
  await place(CATACOMBS, 'Catacombs of Rome (fixture)', 'Archaeology', 12.4964, 41.9028);
  await place(CALLIXTUS, 'Catacombs of San Callisto (fixture)', 'Archaeology', 12.5106, 41.8587);
  await place(DOMITILLA, 'Catacombs of Domitilla (fixture)', 'Archaeology', 12.5072, 41.8566);
  await place(SEBASTIANO, 'Catacombs of San Sebastiano (fixture)', 'Archaeology', 12.5155, 41.8555);
  await place(PRISCILLA, 'Catacombs of Priscilla (fixture)', 'Archaeology', 12.5085, 41.9283);
  for (const id of [CALLIXTUS, DOMITILLA, SEBASTIANO]) await hasPart(item(CATACOMBS), item(id));
  await partOf(item(PRISCILLA), item(CATACOMBS));
  await hasPart(item(CATACOMBS), SANT_AGNESE);
  await hasPart(item(CATACOMBS), GENEROSA);
  await located(item(CALLIXTUS), 12.5106, 41.8587);
  await located(item(DOMITILLA), 12.5072, 41.8566);
  await located(item(SEBASTIANO), 12.5155, 41.8555);
  await located(item(PRISCILLA), 12.5085, 41.9283);
  await located(SANT_AGNESE, 12.5195, 41.9225);

  // A sculpture series: Berlin, Frankfurt and Celle, none of them located in the subset.
  await place(AIRLIFT, 'Airlift Memorial (fixture)', 'Monuments & memorials', 13.4011, 52.4836);
  await claim(item(AIRLIFT), 'P31', SCULPTURE_SERIES, SCULPTURE_SERIES);
  await pool.query("INSERT INTO wikidata_labels (id, language, label) VALUES ($1, 'en', 'sculpture series (fixture)') ON CONFLICT DO NOTHING", [SCULPTURE_SERIES]);
  for (const part of AIRLIFT_PARTS) await hasPart(item(AIRLIFT), part);

  // Khajuraho: the item Places of worship knows it by is the World Heritage site's, and the site is a whole.
  await place(KHAJURAHO_SITE, 'Khajuraho Group of Monuments (fixture)', WORLD_HERITAGE, 79.9199, 24.8318);
  await place(KHAJURAHO, 'Khajuraho Group of Monuments (fixture, Places of worship)', 'Places of worship', 79.9199, 24.8318);
  await place(KANDARIYA, 'Kandariya Mahadeva Temple (fixture)', 'Places of worship', 79.9195, 24.8525);
  await curatorPart(KHAJURAHO_SITE, KANDARIYA);
  await hasPart(item(KHAJURAHO), item(KANDARIYA));
  await hasPart(item(KHAJURAHO), JAVARI);
  await located(item(KANDARIYA), 79.9195, 24.8525);
  await located(JAVARI, 79.9452, 24.8470);

  // Maman: a whole of its casts already, whose item names casts across the world.
  await place(MAMAN, 'Maman (fixture)', 'Public art', -75.6972, 45.4295);
  await place(MAMAN_CAST, 'Maman, its cast in Bilbao (fixture)', 'Public art', -2.9340, 43.2687);
  await curatorPart(MAMAN, MAMAN_CAST);
  await hasPart(item(MAMAN), item(MAMAN_CAST));
  await hasPart(item(MAMAN), MAMAN_TOKYO);
  await located(item(MAMAN_CAST), -2.9340, 43.2687);
  await located(MAMAN_TOKYO, 139.7300, 35.6604);

  // Ostia: a site's own buildings, under 2 km apart, two of them catalogue places near its pin.
  await place(OSTIA, 'Ostia Antica (fixture)', 'Archaeology', 12.2920, 41.7558);
  for (const [i, part] of OSTIA_PARTS.entries()) {
    await hasPart(item(OSTIA), part);
    await located(part, 12.2850 + i * 0.006, 41.7540 + i * 0.002);
  }
  await place(OSTIA_THEATRE, 'Theatre of Ostia (fixture)', 'Archaeology', 12.2915, 41.7557);
  await place(OSTIA_FORUM, 'Forum of Ostia (fixture)', 'Archaeology', 12.2930, 41.7550);
  await partOf(item(OSTIA_THEATRE), item(OSTIA));
  await partOf(item(OSTIA_FORUM), item(OSTIA));
});

afterEach(() => {
  vi.restoreAllMocks();
});

afterAll(async () => {
  await clear();
  await pool.end();
});

const admin = () => ({ id: adminId, role: 'admin' } as Express.User);
const ask = () => askSeriesQuestions(ALL);
const answer = (id: number, body: { answer: 'series' | 'not_series'; members?: number[] }) =>
  answerSeriesQuestionRoute({ params: { id }, body, caller: admin() });
/** The place's latest `series_question_answered` history row: the one its history offers to take back. */
async function answerRow(id: number): Promise<number> {
  return (await pool.query<{ id: number }>(
    "SELECT max(id) AS id FROM experience_curation_log WHERE experience_id = $1 AND action = 'series_question_answered'", [id],
  )).rows[0].id;
}
const takeBack = async (id: number, answerLogId?: number) =>
  takeBackSeriesAnswer({ params: { id }, body: { answerLogId: answerLogId ?? await answerRow(id) }, caller: admin() });

/**
 * Jev's reading of what a visitor finds at the place, recorded for the place
 * as it stands, as a run's read records it; `question` overrides the question
 * it answered.
 */
async function readAs(id: number, reading: string, confidence: number, question?: string): Promise<void> {
  await pool.query(
    `INSERT INTO experience_visit_suggestions (experience_id, asked, reading, confidence, probabilities, model)
     SELECT e.id, CASE WHEN $4::text IS NULL THEN ${askedSql('e')} ELSE jsonb_set(${askedSql('e')}, '{question}', to_jsonb($4::text)) END,
            $2, $3, '{}', 'fixture'
       FROM experiences e WHERE e.id = $1`,
    [id, reading, confidence, question ?? null],
  );
}

/** The questions among the fixture's places, as the check wrote them. */
async function questions(): Promise<Array<{ experience_id: number; found_by: string; offered_ids: number[]; answer: string | null }>> {
  return (await pool.query(
    `SELECT experience_id, found_by, offered_ids, answer FROM experience_series_proposals
      WHERE experience_id = ANY($1::int[]) ORDER BY experience_id`, [ALL],
  )).rows;
}

/** The card of a place, as the queue reads it for an admin, or undefined where it is not asked. */
async function card(id: number): Promise<SeriesQuestion | undefined> {
  const read = await querySeriesQuestions([id], {
    params: [adminId], membershipSourceFilter: '', membershipScopeFilter: 'TRUE', isAdmin: true,
  });
  const row = read.rows[0] as { series_question: unknown } | undefined;
  return row && SeriesQuestion.parse(row.series_question);
}

async function parts(whole: number): Promise<number[]> {
  return (await pool.query<{ part_id: number }>(
    'SELECT part_id FROM experience_parts WHERE whole_id = $1 ORDER BY part_id', [whole],
  )).rows.map(row => row.part_id);
}

async function ground(id: number): Promise<{ shape: string; pinned: boolean; pin: boolean }> {
  return (await pool.query<{ shape: string; pinned: boolean; pin: boolean }>(
    'SELECT shape, shape_pinned_by IS NOT NULL AS pinned, pin IS NOT NULL AS pin FROM experiences WHERE id = $1', [id],
  )).rows[0];
}

/** Whether the place's latest take-back says the question is asked again. */
async function askedAgainSaid(id: number): Promise<unknown> {
  return (await pool.query<{ said: unknown }>(
    `SELECT details->'askedAgain' AS said FROM experience_curation_log
      WHERE experience_id = $1 AND action = 'series_question_taken_back' ORDER BY id DESC LIMIT 1`, [id],
  )).rows[0]?.said;
}

/** The shape the curator's menu pins as *Shown by its parts*, with the coordinate kept as curated. */
async function pinNone(id: number): Promise<void> {
  await pool.query("UPDATE experiences SET shape = 'none', shape_pinned_by = $2, shape_pinned_at = NOW() WHERE id = $1", [id, adminId]);
}

/** The places the place's *Parts* section offers, with why one cannot be chosen, and whether it reads as a group. */
async function offered(id: number): Promise<{ series: boolean; offered: Array<[number, string | null]>; standing: number[] }> {
  const read = await listPlaceParts({ params: { id }, caller: admin() });
  return {
    series: read.series,
    offered: read.offered.map(row => [row.place.id, row.taken]),
    standing: read.parts.filter(row => row.standing).map(row => row.place.id),
  };
}

async function acts(id: number): Promise<string[]> {
  return (await pool.query<{ action: string }>(
    'SELECT action FROM experience_curation_log WHERE experience_id = $1 ORDER BY id', [id],
  )).rows.map(row => row.action);
}

describe('the series check (#2126)', () => {
  it('asks the Catacombs of Rome by its far parts with four places, and the Airlift Memorial by its class with none', async () => {
    expect(await ask()).toEqual({ asked: 2, withdrawn: 0 });
    expect(await questions()).toEqual([
      { experience_id: CATACOMBS, found_by: 'far_parts', offered_ids: MEMBERS, answer: null },
      { experience_id: AIRLIFT, found_by: 'ensemble_class', offered_ids: [], answer: null },
    ]);
  });

  it('asks neither Khajuraho, whose item a whole holds, nor Maman, a whole, nor Ostia, whose parts and catalogue places lie close', async () => {
    await ask();
    const asked = (await questions()).map(q => q.experience_id);
    for (const id of [KHAJURAHO, KHAJURAHO_SITE, MAMAN, OSTIA, ...MEMBERS]) expect(asked).not.toContain(id);
  });

  it('asks a place Jev reads as a group by that reading, where Wikidata gives no signal (#3308)', async () => {
    // Ostia's parts lie close: no signal of Wikidata's asks it. Jev reads it as a group, surely, as it stands.
    await readAs(OSTIA, 'group', 0.93);
    // Maman is a whole already: no reading asks it.
    await readAs(MAMAN, 'group', 0.99);

    await ask();

    expect((await questions()).filter(q => q.found_by === 'read_as_group'))
      .toEqual([{ experience_id: OSTIA, found_by: 'read_as_group', offered_ids: [OSTIA_THEATRE, OSTIA_FORUM].sort(), answer: null }]);
    expect(await card(OSTIA)).toMatchObject({ readAsGroup: 0.93 });
    // A question Wikidata asks shows no such reading.
    expect(await card(CATACOMBS)).toMatchObject({ readAsGroup: null });
  });

  it('asks no place by a group reading under the bar, of another question, or older than its newest reading (#3308)', async () => {
    await readAs(OSTIA, 'group', 0.65);
    await ask();
    expect((await questions()).map(q => q.experience_id)).not.toContain(OSTIA);

    await readAs(OSTIA, 'group', 0.95, 'an-older-question');
    await ask();
    expect((await questions()).map(q => q.experience_id)).not.toContain(OSTIA);

    // Asked by a sure reading, and taken back once the newest reading of the place says otherwise.
    await readAs(OSTIA, 'group', 0.95);
    await ask();
    expect((await questions()).map(q => q.experience_id)).toContain(OSTIA);
    await readAs(OSTIA, 'visit', 0.9);
    expect(await ask()).toMatchObject({ withdrawn: 1 });
    expect((await questions()).map(q => q.experience_id)).not.toContain(OSTIA);
  });

  it('measures parts on the ground, across the antimeridian and near the pole, and reads no coordinate off the Earth', async () => {
    // Three ruins on Taveuni's coast either side of 180°, 4.4 km from end to end.
    await place(DATELINE, 'Ruins across the antimeridian (fixture)', 'Archaeology', 179.98, -16.8);
    for (const [i, lon] of [179.999, -179.999, 179.96].entries()) {
      await hasPart(item(DATELINE), DATELINE_PARTS[i]);
      await located(DATELINE_PARTS[i], lon, -16.8);
    }
    // Three huts at 80° N: the two farthest apart in degrees are 2.7 km apart, the third 3.3 km from either.
    await place(POLAR, 'Huts at 80 degrees north (fixture)', 'Archaeology', 0.09, 80.01);
    for (const [i, [lon, lat]] of [[0.02, 80], [0.16, 80], [0.09, 80.0275]].entries()) {
      await hasPart(item(POLAR), POLAR_PARTS[i]);
      await located(POLAR_PARTS[i], lon, lat);
    }
    // A coordinate in Berlin, and one its item states on the Moon; its two parts in Berlin, one also on the Moon, stated first.
    const lunar = { latitude: 0.67, longitude: 23.47, globe: 'http://www.wikidata.org/entity/Q405' };
    await place(MOON, 'A monument with a lunar coordinate (fixture)', 'Monuments & memorials', 13.40, 52.52);
    await located(item(MOON), 13.40, 52.52);
    await claim(item(MOON), 'P625', lunar, null);
    for (const part of MOON_PARTS) await hasPart(item(MOON), part);
    await located(MOON_PARTS[0], 13.40, 52.52);
    await claim(MOON_PARTS[1], 'P625', lunar, null);
    await located(MOON_PARTS[1], 13.405, 52.52);
    await ask();
    const found = new Map((await questions()).map(q => [q.experience_id, q.found_by]));
    expect(found.get(DATELINE)).toBe('far_parts');
    expect(found.get(POLAR)).toBe('far_parts');
    expect(found.has(MOON)).toBe(false);
  });

  it("asks no place by its own coordinates: a move's old one, or a tunnel's two portals", async () => {
    // The Temple of Taffeh: in Leiden since 1971, its coordinate in Nubia ended that year and outranked.
    await place(TAFFEH, 'Temple of Taffeh (fixture)', 'Places of worship', 4.4858, 52.1583);
    await located(item(TAFFEH), 4.4858, 52.1583, { rank: 1, qualifiers: { P580: time(1971) } });
    await located(item(TAFFEH), 32.8721, 23.6197, { qualifiers: { P582: time(1971) } });
    // A road tunnel's north and south portals, 7.9 km apart at one rank.
    await place(TUNNEL, 'Gleinalm Tunnel (fixture)', 'Bridges & engineering marvels', 15.1530, 47.2950);
    await located(item(TUNNEL), 15.1530, 47.2950);
    await located(item(TUNNEL), 15.2140, 47.2400);
    await ask();
    const asked = (await questions()).map(q => q.experience_id);
    expect(asked).not.toContain(TAFFEH);
    expect(asked).not.toContain(TUNNEL);
  });

  it('takes back an open question a second coordinate asked once', async () => {
    await place(TUNNEL, 'Gleinalm Tunnel (fixture)', 'Bridges & engineering marvels', 15.1530, 47.2950);
    await located(item(TUNNEL), 15.1530, 47.2950);
    await located(item(TUNNEL), 15.2140, 47.2400);
    await pool.query(
      "INSERT INTO experience_series_proposals (experience_id, found_by, own_spread_m) VALUES ($1, 'second_point', 7943)", [TUNNEL],
    );
    expect(await ask()).toEqual({ asked: 2, withdrawn: 1 });
    expect(await card(TUNNEL)).toBeUndefined();
  });

  it('shows on the card its own coordinates as the run reads them: at their best rank, none ended', async () => {
    // Berlin and Celle at the best rank, Celle stated as not ended (no value); Frankfurt outranked,
    // and once more at the best rank but ended.
    await located(item(AIRLIFT), 13.4011, 52.4836, { rank: 1 });
    await located(item(AIRLIFT), 10.0567, 52.6258, { rank: 1, qualifiers: { P582: [{ novalue: true }] } });
    await located(item(AIRLIFT), 8.6011, 50.0390);
    await located(item(AIRLIFT), 8.6011, 50.0390, { rank: 1, qualifiers: { P582: time(2005) } });
    await ask();
    const { ownSpreadM } = (await card(AIRLIFT))!;
    // Berlin to Celle, 227 km; Berlin to Frankfurt would be 431 km.
    expect(ownSpreadM).toBeGreaterThan(220_000);
    expect(ownSpreadM).toBeLessThan(235_000);
  });

  it('keeps the question of a place a curator made a group from its card since, as it read it', async () => {
    await ask();
    await pinNone(CATACOMBS);
    expect(await ask()).toEqual({ asked: 0, withdrawn: 0 });
    expect(await questions()).toContainEqual({ experience_id: CATACOMBS, found_by: 'far_parts', offered_ids: MEMBERS, answer: null });
    expect(await card(CATACOMBS)).toBeUndefined();
  });

  it('takes back an open question it no longer asks, and asks no place a curator pinned the shape of', async () => {
    await ask();
    await pool.query("UPDATE experiences SET shape = 'point', shape_pinned_by = $2, shape_pinned_at = NOW() WHERE id = $1", [AIRLIFT, adminId]);
    expect(await ask()).toEqual({ asked: 0, withdrawn: 1 });
    expect((await questions()).map(q => q.experience_id)).toEqual([CATACOMBS]);
  });
});

describe('the series card (#2126)', () => {
  it('shows what the check read and offers the four catacombs, nearest first', async () => {
    await ask();
    const question = await card(CATACOMBS);
    expect(question).toMatchObject({ item: item(CATACOMBS), parts: 6, partsNamed: expect.any(Array), groupClass: null });
    expect(question!.partsSpreadM).toBeGreaterThan(3000);
    expect(question!.members.map(m => m.place.id)).toEqual([PRISCILLA, CALLIXTUS, DOMITILLA, SEBASTIANO]);
    expect(question!.members.every(m => m.inScope)).toBe(true);
    expect(await card(AIRLIFT)).toMatchObject({ groupClass: { item: SCULPTURE_SERIES, label: expect.stringContaining('sculpture series') }, members: [] });
  });
});

describe("a curator's answer to the series question (#2126)", () => {
  it('publishes the selected missing part, keeps its identity and visit on take-back, and rejects stale evidence', async () => {
    await pool.query(`INSERT INTO wikidata_labels (id, language, label) VALUES
      ($1, 'en', 'Sant Agnese'), ($2, 'en', 'Generosa')`, [SANT_AGNESE, GENEROSA]);
    await ask();
    const params = { id: CATACOMBS };
    const caller = admin();
    const read = () => getSeriesCandidates({ params, caller });
    const save = (version: string, ...items: string[]) => answerSeriesQuestionRoute({
      params, caller, body: { answer: 'series', members: MEMBERS, additions: { version, items } },
    });
    const first = await read();
    expect(first.candidates).toHaveLength(6);
    expect(first.candidates.find(c => c.item === GENEROSA)?.reason).toMatch(/coordinates/);
    await expect(save(first.version, GENEROSA)).rejects.toMatchObject({ statusCode: 409 });
    await expect(save(first.version, item(OSTIA))).rejects.toMatchObject({ statusCode: 409 });
    await ask();
    await expect(save(first.version, SANT_AGNESE)).rejects.toMatchObject({ statusCode: 409 });
    const { version } = await read();
    const saved = await save(version, SANT_AGNESE);
    expect(saved.members).toHaveLength(5);
    const added = saved.members[4];
    expect(await parts(CATACOMBS)).toEqual([...MEMBERS, added]);
    expect((await pool.query('SELECT offered FROM whole_leaves WHERE whole_id=$1 AND leaf_id=$2', [CATACOMBS, added])).rows)
      .toEqual([{ offered: true }]);
    await expect(save(version, SANT_AGNESE)).rejects.toMatchObject({ statusCode: 409 });
    await pool.query('INSERT INTO user_visits (user_id, experience_id) VALUES ($1, $2)', [adminId, added]);
    await takeBack(CATACOMBS);
    expect(await parts(CATACOMBS)).toEqual([]);
    expect((await pool.query('SELECT 1 FROM user_visits WHERE experience_id=$1', [added])).rowCount).toBe(1);
    expect((await read()).candidates.find(c => c.item === SANT_AGNESE)?.memberId).toBe(added);
  });

  it('makes the Catacombs a group of its four catacombs: its pin goes and the question is not asked again', async () => {
    await ask();
    expect(await answer(CATACOMBS, { answer: 'series', members: MEMBERS }))
      .toEqual({ experienceId: CATACOMBS, answer: 'series', members: MEMBERS, mergeId: null });
    expect(await parts(CATACOMBS)).toEqual(MEMBERS);
    expect(await ground(CATACOMBS)).toEqual({ shape: 'none', pinned: true, pin: false });
    expect(await acts(CATACOMBS)).toEqual(['part_added', 'part_added', 'part_added', 'part_added', 'series_question_answered']);
    await ask();
    expect(await questions()).toContainEqual({ experience_id: CATACOMBS, found_by: 'far_parts', offered_ids: MEMBERS, answer: 'series' });
    expect(await card(CATACOMBS)).toBeUndefined();
    await expect(answer(CATACOMBS, { answer: 'not_series' })).rejects.toMatchObject({ statusCode: 409 });
  });

  it('makes the Airlift Memorial a group with no part yet, and one place is never asked again', async () => {
    await ask();
    await answer(AIRLIFT, { answer: 'series', members: [] });
    expect(await ground(AIRLIFT)).toEqual({ shape: 'none', pinned: true, pin: false });
    await answer(CATACOMBS, { answer: 'not_series' });
    expect(await parts(CATACOMBS)).toEqual([]);
    expect(await ground(CATACOMBS)).toMatchObject({ shape: 'point', pinned: false });
    expect(await ask()).toEqual({ asked: 0, withdrawn: 0 });
    expect(await card(CATACOMBS)).toBeUndefined();
  });

  it('refuses to make the Catacombs a group while another place stands merged into them, and writes nothing (ADR-0218 decision 13)', async () => {
    await ask();
    // Ostia Antica's entry folded into the Catacombs by mistake, the merge still standing.
    await pool.query('UPDATE experiences SET merged_into_id = $1 WHERE id = $2', [CATACOMBS, OSTIA]);
    await pool.query(
      `INSERT INTO experience_merges (survivor_id, folded_id, merged_by, reason, moved) VALUES ($1, $2, $3, 'curator', '{}'::jsonb)`,
      [CATACOMBS, OSTIA, adminId],
    );
    // The pin and the first catacomb make it a group, which the standing merge refuses.
    await expect(answer(CATACOMBS, { answer: 'series', members: MEMBERS }))
      .rejects.toMatchObject({ statusCode: 409, body: expect.objectContaining({ code: 'merged-onto' }) });
    expect(await parts(CATACOMBS)).toEqual([]);
    expect(await ground(CATACOMBS)).toMatchObject({ shape: 'point', pinned: false });
  });

  it('takes no place the check did not offer', async () => {
    await ask();
    await expect(answer(CATACOMBS, { answer: 'series', members: [CALLIXTUS, OSTIA] })).rejects.toMatchObject({ statusCode: 409 });
    expect(await parts(CATACOMBS)).toEqual([]);
    expect((await questions())[0].answer).toBeNull();
  });

  it('neither offers nor takes a catacomb a curator kept out of the Catacombs: that is put back from its card', async () => {
    await ask();
    await curatorPart(CATACOMBS, DOMITILLA, 'refused');
    expect((await card(CATACOMBS))!.members.map(m => m.place.id)).toEqual([PRISCILLA, CALLIXTUS, SEBASTIANO]);
    await expect(answer(CATACOMBS, { answer: 'series', members: [CALLIXTUS, DOMITILLA] })).rejects.toMatchObject({ statusCode: 409 });
    expect(await parts(CATACOMBS)).toEqual([]);
    expect((await questions())[0].answer).toBeNull();
  });

  it('refuses a group that would nest a fifth place, naming the chain, and writes nothing', async () => {
    await ask();
    for (const [i, id] of ABOVE.entries()) await place(id, `A whole ${i + 1} (fixture)`, 'Squares & streets', 12.49, 41.90);
    await curatorPart(ABOVE[0], ABOVE[1]);
    await curatorPart(ABOVE[1], ABOVE[2]);
    await curatorPart(ABOVE[2], CATACOMBS);
    await expect(answer(CATACOMBS, { answer: 'series', members: [CALLIXTUS] })).rejects.toMatchObject({
      statusCode: 409,
      body: {
        code: 'too-deep',
        chain: ['A whole 1 (fixture)', 'A whole 2 (fixture)', 'A whole 3 (fixture)', 'Catacombs of Rome (fixture)', 'Catacombs of San Callisto (fixture)'],
      },
    });
    expect(await parts(CATACOMBS)).toEqual([]);
    expect(await ground(CATACOMBS)).toMatchObject({ pinned: false });
    expect((await questions())[0].answer).toBeNull();
  });
});

describe("taking back a curator's answer to the series question (#2126)", () => {
  it('withdraws the parts the answer made, gives the pin back and asks again', async () => {
    await ask();
    await answer(CATACOMBS, { answer: 'series', members: MEMBERS });
    expect(await takeBack(CATACOMBS)).toEqual({ experienceId: CATACOMBS, withdrawn: 4, shapeRestored: true });
    expect(await parts(CATACOMBS)).toEqual([]);
    expect(await ground(CATACOMBS)).toEqual({ shape: 'point', pinned: false, pin: true });
    expect((await acts(CATACOMBS)).slice(-5)).toEqual(['part_taken_out', 'part_taken_out', 'part_taken_out', 'part_taken_out', 'series_question_taken_back']);
    expect(await askedAgainSaid(CATACOMBS)).toBe(true);
    await ask();
    expect((await card(CATACOMBS))?.members).toHaveLength(4);
  });

  it('refuses a take-back whose answer was given again between its read and its locks', async () => {
    await ask();
    await answer(CATACOMBS, { answer: 'series', members: MEMBERS });
    const query = pool.query.bind(pool) as (text: string, values?: unknown[]) => Promise<unknown>;
    // The take-back's first read finds the answer; the answer is given again before it locks.
    vi.spyOn(pool, 'query').mockImplementationOnce((async (text: string, values?: unknown[]) => {
      const read = await query(text, values);
      await query("UPDATE experience_series_proposals SET answered_at = answered_at + interval '1 second' WHERE experience_id = $1", [CATACOMBS]);
      return read;
    }) as never);
    await expect(takeBack(CATACOMBS)).rejects.toMatchObject({ statusCode: 409 });
    expect(await parts(CATACOMBS)).toEqual([...MEMBERS].sort((x, y) => x - y));
  });

  it('refuses a take-back offered on an earlier answer, and keeps a member a curator added again since', async () => {
    await ask();
    await answer(AIRLIFT, { answer: 'not_series' });
    const first = await answerRow(AIRLIFT);
    await takeBack(AIRLIFT);
    await answer(AIRLIFT, { answer: 'not_series' });
    await expect(takeBack(AIRLIFT, first)).rejects.toMatchObject({ statusCode: 409 });
    expect((await questions()).find(q => q.experience_id === AIRLIFT)!.answer).toBe('not_series');

    await answer(CATACOMBS, { answer: 'series', members: MEMBERS });
    // Taken out of the Catacombs from its card, then added again: that curator's word, not the answer's.
    await pool.query('DELETE FROM source_records WHERE source_id = 11 AND whole_id = $1 AND experience_id = $2', [CATACOMBS, DOMITILLA]);
    await curatorPart(CATACOMBS, DOMITILLA);
    expect(await takeBack(CATACOMBS)).toMatchObject({ withdrawn: 3 });
    expect(await parts(CATACOMBS)).toEqual([DOMITILLA]);
  });

  it('keeps a shape a curator pinned since the answer', async () => {
    await ask();
    await answer(AIRLIFT, { answer: 'series', members: [] });
    await pool.query("UPDATE experiences SET shape = 'point', shape_pinned_at = NOW() WHERE id = $1", [AIRLIFT]);
    expect(await takeBack(AIRLIFT)).toEqual({ experienceId: AIRLIFT, withdrawn: 0, shapeRestored: false });
    expect(await ground(AIRLIFT)).toMatchObject({ shape: 'point', pinned: true });
    // The pinned shape answers it: the history does not say it is asked again.
    expect(await askedAgainSaid(AIRLIFT)).toBe(false);
  });

  it('keeps a none a curator pinned since one place, which the answer never pinned', async () => {
    await ask();
    await answer(AIRLIFT, { answer: 'not_series' });
    await pool.query("UPDATE experiences SET shape = 'none', shape_pinned_by = $2, shape_pinned_at = NOW() WHERE id = $1", [AIRLIFT, adminId]);
    expect(await takeBack(AIRLIFT)).toEqual({ experienceId: AIRLIFT, withdrawn: 0, shapeRestored: false });
    expect(await ground(AIRLIFT)).toEqual({ shape: 'none', pinned: true, pin: false });
  });

  it('takes back one place, asking it again', async () => {
    await ask();
    await answer(CATACOMBS, { answer: 'not_series' });
    expect(await takeBack(CATACOMBS)).toEqual({ experienceId: CATACOMBS, withdrawn: 0, shapeRestored: false });
    expect(await card(CATACOMBS)).toBeDefined();
    await expect(takeBack(CATACOMBS)).rejects.toMatchObject({ statusCode: 409 });
  });
});

describe("a group of places made from its card is offered its parts on its card (#2126, mock M3)", () => {
  /** The four catacombs by name, as the section lists them. */
  const BY_NAME = [DOMITILLA, PRISCILLA, CALLIXTUS, SEBASTIANO];

  it('offers the Catacombs, once Shown by its parts, exactly the four catacombs Wikidata names, and no place before', async () => {
    await ask();
    expect(await offered(CATACOMBS)).toEqual({ series: false, offered: [], standing: [] });
    await pool.query("UPDATE experiences SET shape = 'point', shape_pinned_by = $2, shape_pinned_at = NOW() WHERE id = $1", [CATACOMBS, adminId]);
    expect(await offered(CATACOMBS)).toEqual({ series: false, offered: [], standing: [] });
    await pinNone(CATACOMBS);
    await ask();
    expect(await offered(CATACOMBS)).toEqual({ series: true, offered: BY_NAME.map(id => [id, null]), standing: [] });
    // A place the check never asked is offered nothing but the search.
    await pinNone(OSTIA);
    expect(await offered(OSTIA)).toEqual({ series: true, offered: [], standing: [] });
  });

  it('adds a part from the offer, which leaves the three others offered, and Undo puts it back among them', async () => {
    await ask();
    await pinNone(CATACOMBS);
    await addPart({ params: { id: CATACOMBS }, body: { partId: CALLIXTUS, makesWhole: true }, caller: admin() });
    expect(await offered(CATACOMBS)).toEqual({ series: true, offered: [DOMITILLA, PRISCILLA, SEBASTIANO].map(id => [id, null]), standing: [CALLIXTUS] });
    await takeOutPart({ params: { id: CATACOMBS }, body: { partId: CALLIXTUS }, caller: admin() });
    expect(await offered(CATACOMBS)).toEqual({ series: true, offered: BY_NAME.map(id => [id, null]), standing: [] });
  });

  it('refuses an add that would nest a fifth place, and says which offered place is one of its wholes', async () => {
    await ask();
    await pinNone(CATACOMBS);
    for (const [i, id] of ABOVE.entries()) await place(id, `A whole ${i + 1} (fixture)`, 'Squares & streets', 12.49, 41.90);
    await curatorPart(ABOVE[0], ABOVE[1]);
    await curatorPart(ABOVE[1], ABOVE[2]);
    await curatorPart(ABOVE[2], CATACOMBS);
    await expect(addPart({ params: { id: CATACOMBS }, body: { partId: CALLIXTUS, makesWhole: true }, caller: admin() }))
      .rejects.toMatchObject({ statusCode: 409, body: { code: 'too-deep' } });
    expect(await parts(CATACOMBS)).toEqual([]);
    // Priscilla made a whole the Catacombs are a part of: adding it back would close a loop.
    await curatorPart(PRISCILLA, ABOVE[0]);
    expect((await offered(CATACOMBS)).offered).toContainEqual([PRISCILLA, 'loop']);
  });

  it('leaves out a place a curator kept out, which the section lists to put back', async () => {
    await ask();
    await pinNone(CATACOMBS);
    await curatorPart(CATACOMBS, DOMITILLA, 'refused');
    const read = await listPlaceParts({ params: { id: CATACOMBS }, caller: admin() });
    expect(read.offered.map(row => row.place.id)).toEqual([PRISCILLA, CALLIXTUS, SEBASTIANO]);
    expect(read.parts.map(row => [row.place.id, row.standing])).toEqual([[DOMITILLA, false]]);
  });
});
