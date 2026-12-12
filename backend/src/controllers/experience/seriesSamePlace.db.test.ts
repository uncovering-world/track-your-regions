import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SeriesQuestion } from '../../api/responses/seriesQuestion.js';
import { pool } from '../../db/index.js';
import { askSeriesQuestions } from '../../services/sync/seriesCandidates.js';
import { findPartCandidates } from './partRecordRead.js';
import { undoMerge } from './placeMerge.js';
import { answerSeriesQuestionRoute, takeBackSeriesAnswer } from './seriesAnswers.js';
import { querySeriesQuestions } from './seriesQuestions.js';

/**
 * The series question's third answer, *the same place as …* (#2126), and the
 * search it picks the place with, against PostgreSQL and a Wikidata subset of
 * the fixture's own.
 *
 * Modelled on Medinet Habu (Archaeology) on the development catalogue of
 * 2026-12-09: the Mortuary Temple of Ramesses III (Places of worship) stands
 * 70 m from its pin and names it as its whole; the Mortuary Temple of
 * Amenhotep III 771 m off and Thebes (Archaeology) 919 m off. No signal over
 * its threshold asks Medinet Habu on dev, so the fixture states a group class
 * of it. Ids and items are the fixture's own, deleted before and after.
 */

const RAMESSES = 98851;
const MEDINET_HABU = 98852;
const AMENHOTEP = 98853;
const THEBES = 98854;
const NECROPOLIS = 98855;
const DEIR = 98856;
const ALL = [RAMESSES, MEDINET_HABU, AMENHOTEP, THEBES, NECROPOLIS, DEIR];
const ADMIN = '00000000-0000-4000-8000-000000098851';
/** Group of structures or buildings, stated directly (`GROUP_CLASSES`). */
const GROUP_OF_STRUCTURES = 'Q18247357';

const item = (id: number) => `Q${id}`;
let adminId = 0;

async function clear(): Promise<void> {
  await pool.query('DELETE FROM experience_series_proposals WHERE experience_id = ANY($1::int[])', [ALL]);
  await pool.query('DELETE FROM experience_merges WHERE survivor_id = ANY($1::int[]) OR folded_id = ANY($1::int[])', [ALL]);
  await pool.query('UPDATE experiences SET merged_into_id = NULL WHERE id = ANY($1::int[])', [ALL]);
  await pool.query('DELETE FROM experiences WHERE id = ANY($1::int[])', [ALL]);
  await pool.query('DELETE FROM users WHERE uuid = $1', [ADMIN]);
  await pool.query('DELETE FROM wikidata_claims WHERE subject = ANY($1::text[])', [ALL.map(item)]);
}

/** A place with its admitted, published record in the kind its source fills, under its own item. */
async function place(id: number, name: string, source: string, lon: number, lat: number): Promise<void> {
  await pool.query('INSERT INTO experiences (id, name, location) VALUES ($1, $2, ST_SetSRID(ST_MakePoint($3, $4), 4326))', [id, name, lon, lat]);
  await pool.query(
    `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at, reported_location)
     SELECT $1::int, s.kind_id, s.id, $3::text, 'auto', NOW(), ST_SetSRID(ST_MakePoint($4, $5), 4326)
       FROM experience_sources s WHERE s.name = $2`,
    [id, source, item(id), lon, lat],
  );
}

/** A curator's record making `part` a part of `whole`, as `setCuratorPartRecord` writes it. */
async function curatorPart(whole: number, part: number): Promise<void> {
  await pool.query(
    `INSERT INTO source_records (experience_id, whole_id, source_id, external_id, admission, curated_fields, curation_state, published_at)
     VALUES ($1::int, $2::int, 11, 'curator-' || $2::int || '-' || $1::int, 'admitted', ARRAY['admission']::varchar[], 'verified', NOW())`,
    [part, whole],
  );
}

let statements = 0;
async function claim(subject: string, property: string, value: unknown, valueItem: string | null): Promise<void> {
  statements += 1;
  await pool.query(
    'INSERT INTO wikidata_claims (subject, property, statement_id, rank, value_item, value) VALUES ($1, $2, $3, 0, $4, $5)',
    [subject, property, `${subject}$fixture-${statements}`, valueItem, JSON.stringify(value)],
  );
}

beforeEach(async () => {
  await clear();
  adminId = (await pool.query<{ id: number }>(
    "INSERT INTO users (uuid, display_name, role) VALUES ($1, 'An admin', 'admin') RETURNING id", [ADMIN],
  )).rows[0].id;
  await place(MEDINET_HABU, 'Medinet Habu (fixture)', 'Archaeology', 32.6008, 25.7195);
  // 70 m north-east of its pin.
  await place(RAMESSES, 'Mortuary Temple of Ramesses III (fixture)', 'Places of worship', 32.6013, 25.7199);
  await place(AMENHOTEP, 'Mortuary Temple of Amenhotep III (fixture)', 'Places of worship', 32.6085, 25.7195);
  await place(THEBES, 'Thebes (fixture)', 'Archaeology', 32.6008, 25.7278);
  await claim(item(MEDINET_HABU), 'P31', GROUP_OF_STRUCTURES, GROUP_OF_STRUCTURES);
  await claim(item(RAMESSES), 'P361', item(MEDINET_HABU), item(MEDINET_HABU));
});

afterEach(() => {
  vi.restoreAllMocks();
});

afterAll(async () => {
  await clear();
  await pool.end();
});

const admin = () => ({ id: adminId, role: 'admin' } as Express.User);
const sameAs = (id: number, other: number) =>
  answerSeriesQuestionRoute({ params: { id }, body: { answer: 'same_place', sameAs: other }, caller: admin() });

async function card(id: number): Promise<SeriesQuestion | undefined> {
  const read = await querySeriesQuestions([id], {
    params: [adminId], membershipSourceFilter: '', membershipScopeFilter: 'TRUE', isAdmin: true,
  });
  const row = read.rows[0] as { series_question: unknown } | undefined;
  return row && SeriesQuestion.parse(row.series_question);
}

async function question(id: number): Promise<{ answer: string | null; merge_id: number | null }> {
  return (await pool.query<{ answer: string | null; merge_id: number | null }>(
    'SELECT answer, merge_id FROM experience_series_proposals WHERE experience_id = $1', [id],
  )).rows[0];
}

async function foldedInto(id: number): Promise<number | null> {
  return (await pool.query<{ merged_into_id: number | null }>('SELECT merged_into_id FROM experiences WHERE id = $1', [id])).rows[0].merged_into_id;
}

async function merges(): Promise<number> {
  return (await pool.query<{ n: number }>(
    'SELECT count(*)::int AS n FROM experience_merges WHERE survivor_id = ANY($1::int[])', [ALL],
  )).rows[0].n;
}

describe('the same place as … (#2126)', () => {
  it('folds Medinet Habu into the Mortuary Temple of Ramesses III, the older entry, and names the merge on the question', async () => {
    await askSeriesQuestions(ALL);
    expect(await card(MEDINET_HABU)).toBeDefined();
    const answered = await sameAs(MEDINET_HABU, RAMESSES);
    expect(answered).toEqual({ experienceId: MEDINET_HABU, answer: 'same_place', members: [], mergeId: expect.any(Number) });
    expect(await foldedInto(MEDINET_HABU)).toBe(RAMESSES);
    expect(await question(MEDINET_HABU)).toEqual({ answer: 'same_place', merge_id: answered.mergeId });
    const acts = await pool.query<{ action: string; details: Record<string, unknown> }>(
      "SELECT action, details FROM experience_curation_log WHERE experience_id = $1 AND action IN ('merged', 'series_question_answered') ORDER BY id",
      [MEDINET_HABU],
    );
    expect(acts.rows.map(row => row.action)).toEqual(['merged', 'series_question_answered']);
    expect(acts.rows[1].details).toMatchObject({ answer: 'same_place', mergeId: answered.mergeId, sameAs: { id: RAMESSES } });
    expect(await card(MEDINET_HABU)).toBeUndefined();
  });

  it("is undone by the merge's own Undo, which asks the question again, and has no take-back of its own", async () => {
    await askSeriesQuestions(ALL);
    const { mergeId } = await sameAs(MEDINET_HABU, RAMESSES);
    const answerLogId = (await pool.query<{ id: number }>(
      "SELECT max(id) AS id FROM experience_curation_log WHERE experience_id = $1 AND action = 'series_question_answered'", [MEDINET_HABU],
    )).rows[0].id;
    // Without its own refusal a take-back is still refused, by the folded place, but says nothing of the merge.
    await expect(takeBackSeriesAnswer({ params: { id: MEDINET_HABU }, body: { answerLogId }, caller: admin() }))
      .rejects.toMatchObject({ statusCode: 409, message: expect.stringContaining('Undo the merge from the history') });
    expect(await foldedInto(MEDINET_HABU)).toBe(RAMESSES);

    expect((await undoMerge(mergeId!, adminId)).result).toEqual({ survivorId: RAMESSES, foldedId: MEDINET_HABU });
    expect(await foldedInto(MEDINET_HABU)).toBeNull();
    expect(await question(MEDINET_HABU)).toEqual({ answer: null, merge_id: null });
    expect(await card(MEDINET_HABU)).toBeDefined();
  });

  it('refuses its own whole, a place shown only by its parts, a part of the same whole and a place of its own kind, as the merge does, and writes nothing', async () => {
    await askSeriesQuestions(ALL);
    await place(NECROPOLIS, 'Theban Necropolis (fixture)', 'Monuments & memorials', 32.6050, 25.7300);
    await place(DEIR, 'Deir el-Medina (fixture)', 'Towers', 32.6017, 25.7280);
    await curatorPart(NECROPOLIS, MEDINET_HABU);
    await curatorPart(NECROPOLIS, DEIR);
    // The necropolis, an area with its parts, is a place like any other, and Medinet Habu its own part (ADR-0218 decision 13).
    await expect(sameAs(MEDINET_HABU, NECROPOLIS)).rejects.toMatchObject({ statusCode: 409, body: { error: expect.stringContaining('its own part') } });
    // A curator who calls it a group, shape none, makes it a place shown only by its parts.
    await pool.query("UPDATE experiences SET shape = 'none', shape_pinned_by = $2, shape_pinned_at = NOW() WHERE id = $1", [NECROPOLIS, adminId]);
    await expect(sameAs(MEDINET_HABU, NECROPOLIS)).rejects.toMatchObject({ statusCode: 409, body: { error: expect.stringContaining('Merge the part') } });
    await expect(sameAs(MEDINET_HABU, DEIR)).rejects.toMatchObject({ statusCode: 409, body: { error: expect.stringContaining('one place made of parts') } });
    await expect(sameAs(MEDINET_HABU, THEBES)).rejects.toMatchObject({ statusCode: 409, body: { error: expect.stringContaining('same kind') } });
    expect(await merges()).toBe(0);
    expect(await question(MEDINET_HABU)).toEqual({ answer: null, merge_id: null });
  });

  it('rolls the merge back when the question is answered between its read and its locks', async () => {
    await askSeriesQuestions(ALL);
    const query = pool.query.bind(pool) as (text: string, values?: unknown[]) => Promise<unknown>;
    // The answer's read finds the question open; a curator pins a shape before the merge locks the two.
    vi.spyOn(pool, 'query').mockImplementation((async (text: string, values?: unknown[]) => {
      const read = await query(text, values);
      if (typeof text === 'string' && text.includes('FROM experience_series_proposals q JOIN experiences e')) {
        await query("UPDATE experiences SET shape = 'point', shape_pinned_by = $2, shape_pinned_at = NOW() WHERE id = $1", [MEDINET_HABU, adminId]);
      }
      return read;
    }) as never);
    await expect(sameAs(MEDINET_HABU, RAMESSES)).rejects.toMatchObject({ statusCode: 409 });
    vi.restoreAllMocks();
    expect(await foldedInto(MEDINET_HABU)).toBeNull();
    expect(await merges()).toBe(0);
    expect(await question(MEDINET_HABU)).toEqual({ answer: null, merge_id: null });
  });

  it('refuses an answer to a question no longer open', async () => {
    await askSeriesQuestions(ALL);
    await answerSeriesQuestionRoute({ params: { id: MEDINET_HABU }, body: { answer: 'not_series' }, caller: admin() });
    await expect(sameAs(MEDINET_HABU, RAMESSES)).rejects.toMatchObject({ statusCode: 409 });
    expect(await merges()).toBe(0);
  });
});

describe('the search for the same place (#2126)', () => {
  it('offers the places near it, nearest first, saying which Wikidata names a part and which the merge would refuse', async () => {
    await askSeriesQuestions(ALL);
    await place(NECROPOLIS, 'Theban Necropolis (fixture)', 'Monuments & memorials', 32.6060, 25.7230);
    await place(DEIR, 'Deir el-Medina (fixture)', 'Towers', 32.6030, 25.7215);
    await curatorPart(NECROPOLIS, MEDINET_HABU);
    await curatorPart(NECROPOLIS, DEIR);
    const found = await findPartCandidates({ params: { id: MEDINET_HABU }, query: { role: 'same' }, caller: admin() });
    expect(found.candidates.map(c => [c.place.id, c.taken, c.named_part, c.kept_out, c.also_part_of])).toEqual([
      [RAMESSES, null, true, false, null],
      [DEIR, 'one-whole', false, false, null],
      // Its own whole, an area of two parts 300 m apart: no serial object, and never one place with its part.
      [NECROPOLIS, 'loop', false, false, null],
      [AMENHOTEP, null, false, false, null],
      [THEBES, 'kind', false, false, null],
    ]);
    expect(found.candidates[0].distance_m).toBeGreaterThan(50);
    expect(found.candidates[0].distance_m).toBeLessThan(80);
  });
});
