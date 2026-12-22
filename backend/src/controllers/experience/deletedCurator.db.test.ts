import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { PLACE_STOOD } from '@tyr/shared/lifetime';
import { inTransaction, pool } from '../../db/index.js';
import { lockExperience } from '../../db/experienceWriter.js';
import { heritageOf, writeDangerStays } from '../../db/heritageWriter.js';
import { UNESCO_SOURCE_ID } from '../../db/inscription.js';
import { closeListing, listingsOf, reopenListing, writeListings } from '../../db/listingWriter.js';
import { CURATOR_SOURCE_ID } from '../../db/membership.js';
import { heldPeriodsOf, writePlacePeriods, type SourcedDate, type SourcedPeriod } from '../../db/placePeriodsWriter.js';
import { answerSeriesQuestionFromTheList } from '../../db/seriesQuestionWriter.js';
import { writeComponentLines, type ComponentLine } from '../../services/sync/componentLineWriter.js';
import { writeLifetime } from '../../services/sync/lifetimeWrites.js';
import { editExperienceBodySchema } from '../../types/index.js';
import { editExperience } from './curationEditController.js';
import { getExperience } from './experienceQueryController.js';
import { refuseLiesWithinAnswer } from './liesWithinController.js';
import { takeBackMergeProposalAnswer } from './mergeProposalTakeBackController.js';
import { correctPartListing } from './partListingController.js';
import { listPlaceParts } from './partRecordRead.js';

/**
 * What a curator decided, once their account is deleted (#1176, ADR-0225),
 * against PostgreSQL: Ana's account goes with a plain DELETE, and then the
 * runs and Ben, who curates after her, read and write over her rows. No run
 * writes over her word, and Ben's writes leave it dated as she decided it.
 */

const SITE = 912720;
const SQUARE = 912721;
const CHURCH = 912722;
const UUID = '00000000-0000-4000-8000-00000091272';
const LINES: ComponentLine[] = [
  { name: 'Christiansfeld', ref: '912720-001', lon: 9.484, lat: 55.356, listedSince: 'with-site' },
  { name: 'Gracehill', ref: '912720-002', lon: -6.319, lat: 54.853, listedSince: 2024 },
];

const on = (year: number): SourcedDate => ({ year, month: null, day: null, span: null, circa: false, property: null, statement: null });
const open = (year: number): SourcedPeriod => ({ from: on(year), ended: false, until: null, ending: null, what: null });

type Lock = NonNullable<Awaited<ReturnType<typeof lockExperience>>>['lock'];
type Client = Parameters<Parameters<typeof inTransaction>[0]>[0];
const under = <T>(place: number, write: (client: Client, lock: Lock) => Promise<T>) => inTransaction(async (client) => {
  const locked = await lockExperience(client, place);
  return write(client, locked!.lock);
});

let ana: Express.User;
let ben: Express.User;

const deleteAna = () => pool.query('DELETE FROM users WHERE id = $1', [ana.id]);
const act = (place: number, action: string, details: object | null = null, at = '2026-01-01') => pool.query(
  'INSERT INTO experience_curation_log (experience_id, curator_id, action, details, created_at) VALUES ($1, $2, $3, $4, $5)',
  [place, ana.id, action, details && JSON.stringify(details), at],
);
const recordOf = async (place: number, whole: number | null = null) => (await pool.query<{ id: number; kindId: number }>(
  `SELECT id, kind_id AS "kindId" FROM source_records WHERE experience_id = $1 AND whole_id IS NOT DISTINCT FROM $2`, [place, whole],
)).rows[0];

async function clear(): Promise<void> {
  await pool.query('DELETE FROM experiences WHERE id = ANY($1::int[]) OR id IN (SELECT part_id FROM experience_parts WHERE whole_id = $2)', [[SITE, SQUARE, CHURCH], SITE]);
  await pool.query('DELETE FROM users WHERE uuid LIKE $1', [`${UUID}%`]);
}

async function place(id: number, source: string, key: string, name: string, type: string | null = null): Promise<void> {
  await pool.query('INSERT INTO experiences (id, name, location) VALUES ($1, $2, ST_SetSRID(ST_MakePoint(9.484, 55.356), 4326))', [id, `${name} (deleted curator)`]);
  await pool.query(
    `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, type, admission, curation_state, published_at)
     SELECT $1, kind_id, id, $3, $4, 'admitted', 'auto', NOW() FROM experience_sources WHERE name = $2`, [id, source, key, type],
  );
}

beforeEach(async () => {
  await clear();
  const user = async (n: number, name: string) => (await pool.query<Express.User>(
    `INSERT INTO users (uuid, display_name, role) VALUES ($1, $2, 'admin') RETURNING id, uuid, role`, [`${UUID}${n}`, name])).rows[0];
  ana = await user(1, 'Ana');
  ben = await user(2, 'Ben');
  const { rows: [{ name: heritage }] } = await pool.query<{ name: string }>('SELECT name FROM experience_sources WHERE id = $1', [UNESCO_SOURCE_ID]);
  await place(SITE, heritage, String(SITE), 'Moravian Church Settlements');
  await place(SQUARE, 'Squares & streets', `Q${SQUARE}001`, 'Palace Square', 'square');
  await place(CHURCH, 'Places of worship', `Q${CHURCH}001`, 'St. Nicholas Church');
});

afterAll(async () => {
  await clear();
  await pool.end();
});

describe('a run over what a deleted curator decided', () => {
  it('leaves the shape they pinned', async () => {
    const shapeOf = async () => {
      const { shape, shape_by } = await getExperience({ params: { id: SQUARE }, caller: ben });
      return { shape, shape_by };
    };
    expect((await shapeOf()).shape).toBe('area');
    await editExperience({ params: { id: SQUARE }, body: editExperienceBodySchema.parse({ shape: 'point' }), caller: ana });
    await deleteAna();
    await pool.query('UPDATE experiences SET location = ST_SetSRID(ST_MakePoint(9.485, 55.356), 4326) WHERE id = $1', [SQUARE]);
    await pool.query('SELECT settle_place_shapes(ARRAY[$1::int])', [SQUARE]);
    expect(await shapeOf()).toEqual({ shape: 'point', shape_by: 'curator' });
  });

  it('leaves the standing they said yes to as its source read it', async () => {
    const { id, kindId } = await recordOf(CHURCH);
    const { rows: [{ source }] } = await pool.query<{ source: number }>('SELECT source_id AS source FROM source_records WHERE id = $1', [id]);
    const runReads = (year: number) => under(CHURCH, (client, lock) =>
      writeLifetime(client, lock, { id, kindId }, { place: { stood: [open(year)] } }, { sourceId: source, gated: false, held: false }));
    const stands = async () => (await heldPeriodsOf(pool, CHURCH))[PLACE_STOOD]!.periods.map((period) => period.from?.year);
    await runReads(1195);
    await runReads(1200);
    expect(await stands()).toEqual([1200]);
    await under(CHURCH, (client, lock) => writePlacePeriods(client, lock, PLACE_STOOD, [open(1200)], { sourceId: source, decidedBy: ana.id }));
    await deleteAna();
    await runReads(1300);
    expect(await stands()).toEqual([1200]);
  });

  it('leaves a series question they answered once, and takes one only the catalogue answered', async () => {
    const answered = () => under(SQUARE, (client, lock) => answerSeriesQuestionFromTheList(client, lock, [], {} as never));
    await pool.query(`INSERT INTO experience_series_proposals (experience_id, found_by) VALUES ($1, 'far_parts')`, [SQUARE]);
    await act(SQUARE, 'series_question_answered');
    await deleteAna();
    expect(await answered()).toBeNull();
    await pool.query(`UPDATE experience_curation_log SET actor = 'catalogue' WHERE experience_id = $1`, [SQUARE]);
    expect(await answered()).toBeInstanceOf(Date);
  });
});

describe("a deleted curator's answer another curator's replaced", () => {
  it('is given back when that one is taken back, still a curator\'s, with no one named', async () => {
    const pairOf = async () => (await pool.query(
      `SELECT found_by, answer, answered_by, answered_at::text AS at, answered_by_catalogue AS catalogue
         FROM experience_merge_proposals WHERE place_a = $1 AND place_b = $2`, [SQUARE, CHURCH])).rows;
    await pool.query(
      `INSERT INTO experience_merge_proposals (place_a, place_b, distance_m, name_similarity, exact, reach_m, found_by, answer, answered_by, answered_at)
       VALUES ($1, $2, 0, 0.5, false, 300, 'similar', 'two', $3, '2026-01-01')`, [SQUARE, CHURCH, ana.id]);
    const [answered] = await pairOf();
    await pool.query(`INSERT INTO experience_lies_within (inner_id, outer_id, basis) VALUES ($1, $2, 'point')`, [CHURCH, SQUARE]);
    const { proposalId } = await refuseLiesWithinAnswer({ params: { id: CHURCH, outerId: SQUARE }, caller: ben });
    await deleteAna();

    await takeBackMergeProposalAnswer({ params: { id: SQUARE, proposalId }, caller: ben });
    expect(await pairOf()).toEqual([{ ...answered, answered_by: null }]);
    expect(answered).toMatchObject({ answered_by: ana.id, catalogue: false });
  });
});

describe("a part's dates on the List a deleted curator set", () => {
  const list = (lines = LINES) => writeComponentLines(SITE, lines, { sourceId: UNESCO_SOURCE_ID, syncLogId: null }, {});
  const lineOf = async (name: string) => {
    const { parts } = await listPlaceParts({ params: { id: SITE }, caller: ben });
    const { place: part, list: line } = parts.find((one) => one.place.name === name)!;
    return { partId: part.id, reference: line!.reference, dates: line!.dates, record: (await recordOf(part.id, SITE)).id };
  };
  const correct = async (name: string, year: number, caller: Express.User) => {
    const { partId, reference, dates } = await lineOf(name);
    return correctPartListing({
      params: { id: SITE }, caller,
      body: {
        partId, reference, joined: { year, month: null, day: null }, reasonCode: 'source-page',
        expected: { joined: dates.joined, withSite: dates.with_site, left: dates.left },
      },
    });
  };
  const decidedAt = async (record: number) => (await pool.query<{ at: string }>(
    'SELECT decided_at::text AS at FROM record_listings WHERE record_id = $1 AND ordinal = 1', [record])).rows[0].at;

  beforeEach(async () => {
    const site = await recordOf(SITE);
    await under(SITE, (client, lock) => writeListings(client, lock, site.id, [
      { from: on(2015), ended: false, until: null, ending: null, sourceId: UNESCO_SOURCE_ID, decidedBy: null }]));
    await list();
  });

  it('stay over a run that dates it otherwise, and over a list it leaves and comes back to', async () => {
    await correct('Gracehill', 2023, ana);
    const { record } = await lineOf('Gracehill');
    const before = await decidedAt(record);
    await deleteAna();
    await list();
    expect((await lineOf('Gracehill')).dates).toMatchObject({ joined: { year: 2023 }, by_curator: true });
    // The run's own word that the List names it again, over a listing it wrote as ended.
    await pool.query(`UPDATE record_listings SET ended = true, ending = 'dropped' WHERE record_id = $1`, [record]);
    await under(SITE, (client, lock) => reopenListing(client, lock, record, null));
    expect(await listingsOf(pool, record)).toMatchObject([{ from: { year: 2023 }, ended: false, sourceId: CURATOR_SOURCE_ID, decidedBy: null }]);
    expect(await decidedAt(record)).toBe(before);
  });

  it("stay where they took back that the part left, which keeps the list's own start", async () => {
    const { record } = await lineOf('Gracehill');
    await under(SITE, (client, lock) => closeListing(client, lock, record, null, ana.id));
    await under(SITE, (client, lock) => reopenListing(client, lock, record, ana.id));
    await deleteAna();
    await list([LINES[0], { ...LINES[1], listedSince: 2020 }]);
    expect((await lineOf('Gracehill')).dates).toMatchObject({ joined: { year: 2024 }, by_curator: true });
  });

  it('are corrected by the next curator, whose act it then is', async () => {
    await correct('Gracehill', 2023, ana);
    const { record } = await lineOf('Gracehill');
    const before = await decidedAt(record);
    await deleteAna();
    await correct('Gracehill', 2022, ben);
    expect(await listingsOf(pool, record)).toMatchObject([{ from: { year: 2022 }, decidedBy: ben.id }]);
    expect(await decidedAt(record)).not.toBe(before);
  });
});

describe("a deleted curator's stay on the Danger List", () => {
  it('keeps the day it was decided beside the one the next curator adds, and a new one names its curator', async () => {
    const { id } = await recordOf(SITE);
    await pool.query("UPDATE source_records SET curated_fields = '{heritage.danger}' WHERE id = $1", [id]);
    const stay = (year: number, decidedBy: number | null) =>
      ({ from: on(year), ended: true, until: on(year + 2), sourceId: CURATOR_SOURCE_ID, decidedBy });
    await under(SITE, (client, lock) => writeDangerStays(client, lock, id, [stay(2004, ana.id)]));
    const [held] = (await heritageOf(pool, id)).stays;
    await deleteAna();
    // Before hers, so her row takes another place in the list.
    const theirs = (await heritageOf(pool, id)).stays;
    await under(SITE, (client, lock) => writeDangerStays(client, lock, id, [stay(1990, ben.id), ...theirs]));
    expect((await heritageOf(pool, id)).stays).toMatchObject([
      { from: { year: 1990 }, decidedBy: ben.id }, { from: { year: 2004 }, decidedBy: null, decidedAt: held.decidedAt },
    ]);
    await expect(under(SITE, (client, lock) => writeDangerStays(client, lock, id, [stay(2010, null)]))).rejects.toThrow(/names the curator/);
  });
});
