import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { pool } from '../../db/index.js';
import { leafCountSql } from '../../db/visits.js';
import { askSeriesQuestions } from '../../services/sync/seriesCandidates.js';
import { listPlaceParts } from './partRecordRead.js';
import { answerSeriesQuestionRoute, takeBackSeriesAnswer } from './seriesAnswers.js';
import { answerSeriesFromTheList } from './seriesListAnswers.js';

/**
 * The series question the World Heritage list answers itself (#3080,
 * ADR-0260), against PostgreSQL and a Wikidata subset of the fixture's own.
 *
 * Modelled on Hadrian's Wall on the development catalogue of 2026-12-16: an
 * Archaeology place whose item names its stretches as its parts, each a
 * listed component of the Frontiers of the Roman Empire, a serial World
 * Heritage site. A case takes as many components, and as many offered places
 * that are none, as it needs. Ids and items are the fixture's own, deleted
 * before and after.
 */

const FRONTIERS = 99400;
const WALL = 99401;
/** Stretches of the wall, listed components of the Frontiers in the cases that list them. */
const STRETCHES = Array.from({ length: 12 }, (_, i) => 99410 + i);
/** Places the wall's item names as its parts that the list does not hold: a museum, a visitor centre. */
const STRAYS = [99430, 99431];
const ALL = [FRONTIERS, WALL, ...STRETCHES, ...STRAYS];
const ADMIN = '00000000-0000-4000-8000-000000099400';

const item = (id: number) => `Q${id}001`;
const ITEMS = ALL.map(item);

let adminId = 0;

async function clear(): Promise<void> {
  await pool.query('DELETE FROM experience_merges WHERE survivor_id = ANY($1::int[]) OR folded_id = ANY($1::int[])', [ALL]);
  await pool.query('UPDATE experiences SET merged_into_id = NULL WHERE id = ANY($1::int[])', [ALL]);
  await pool.query('DELETE FROM experiences WHERE id = ANY($1::int[])', [ALL]);
  await pool.query('DELETE FROM users WHERE uuid = $1', [ADMIN]);
  await pool.query('DELETE FROM wikidata_claims WHERE subject = ANY($1::text[])', [ITEMS]);
}

/**
 * A place with its record in the kind its source fills, offered, keyed by its
 * source's scheme, the record reporting the place's point: where a place
 * shown by its parts stands again once they go.
 */
async function place(id: number, name: string, source: string, lon: number, lat: number): Promise<void> {
  await pool.query('INSERT INTO experiences (id, name, location) VALUES ($1, $2, ST_SetSRID(ST_MakePoint($3, $4), 4326))', [id, name, lon, lat]);
  await pool.query(
    `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at, reported_location)
     SELECT $1::int, s.kind_id, s.id, CASE WHEN s.id_scheme = 'whc-site' THEN $1::int::text ELSE $3::text END, 'auto', NOW(),
            ST_SetSRID(ST_MakePoint($4, $5), 4326)
       FROM experience_sources s WHERE s.name = $2`,
    [id, source, item(id), lon, lat],
  );
}

let statements = 0;
/** The wall's item stating P527 "has part" toward `part`, under a statement id of the record's scheme. */
async function hasPart(whole: string, part: string): Promise<void> {
  statements += 1;
  await pool.query(
    'INSERT INTO wikidata_claims (subject, property, statement_id, rank, value_item, value) VALUES ($1, \'P527\', $3, 0, $2, $4)',
    [whole, part, `${whole}$00000000-0000-0000-0000-${String(statements).padStart(12, '0')}`, JSON.stringify(part)],
  );
}

/**
 * How the wall itself is a part of the Frontiers, if at all: by a Wikidata
 * statement, as the Upper Germanic-Rhaetian Limes is a section of the
 * Frontiers of the Roman Empire, or as a listed component of its own, as
 * Lokrum Island and the old town are of the Old City of Dubrovnik.
 */
type WallTie = 'statement' | 'component';

/**
 * The wall, `listed` of its stretches as components of the Frontiers, and
 * `strays` offered places the list does not hold, every one named by the
 * wall's item as its part and lying 2 km and more east of its pin, so the
 * check asks it by its part claims; the wall a part of the Frontiers as `tie`
 * says.
 */
async function seed(listed: number, strays = 0, tie?: WallTie): Promise<{ components: number[]; offered: number[] }> {
  await place(FRONTIERS, 'Frontiers of the Roman Empire (fixture)', 'UNESCO World Heritage Sites', -2.3311, 55.0131);
  await place(WALL, "Hadrian's Wall (fixture)", 'Archaeology', -2.6000, 54.9900);
  const components = STRETCHES.slice(0, listed);
  const others = STRAYS.slice(0, strays);
  for (const [i, id] of [...components, ...others].entries()) {
    await place(id, `Stretch ${i + 1} (fixture)`, 'Archaeology', -2.5600 + i * 0.04, 54.9950);
    await hasPart(item(WALL), item(id));
  }
  await pool.query(
    `INSERT INTO source_records (experience_id, whole_id, source_id, external_id, curation_state, published_at)
     SELECT c.part, $1::int, s.id, $1::int || '-' || lpad(c.n::text, 3, '0'), 'auto', NOW()
       FROM unnest($2::int[]) WITH ORDINALITY AS c(part, n), experience_sources s WHERE s.id_scheme = 'whc-component'`,
    [FRONTIERS, components],
  );
  if (tie !== undefined) {
    await pool.query(
      `INSERT INTO source_records (experience_id, whole_id, source_id, external_id, curation_state, published_at)
       SELECT $1::int, $2::int, s.id, $3::text, 'auto', NOW() FROM experience_sources s WHERE s.id_scheme = $4`,
      tie === 'statement'
        ? [WALL, FRONTIERS, `${item(WALL)}$00000000-0000-0000-0000-000000099400`, 'wikidata-statement']
        : [WALL, FRONTIERS, `${FRONTIERS}-099`, 'whc-component'],
    );
  }
  await askSeriesQuestions(ALL);
  return { components, offered: [...components, ...others].sort((a, b) => a - b) };
}

beforeEach(async () => {
  await clear();
  adminId = (await pool.query<{ id: number }>(
    "INSERT INTO users (uuid, display_name, role) VALUES ($1, 'An admin', 'admin') RETURNING id", [ADMIN],
  )).rows[0].id;
});

afterAll(async () => {
  await clear();
  await pool.end();
});

const admin = () => ({ id: adminId, role: 'admin' } as Express.User);

interface QuestionRow {
  offered_ids: number[];
  answer: string | null;
  answered_by: number | null;
  answered_by_catalogue: boolean;
  answer_basis: unknown;
  member_ids: number[] | null;
  taken_back: boolean;
}

async function question(): Promise<QuestionRow> {
  return (await pool.query<QuestionRow>(
    `SELECT offered_ids, answer, answered_by, answered_by_catalogue, answer_basis, member_ids, taken_back_at IS NOT NULL AS taken_back
       FROM experience_series_proposals WHERE experience_id = $1`, [WALL],
  )).rows[0];
}

async function parts(): Promise<number[]> {
  return (await pool.query<{ part_id: number }>(
    'SELECT part_id FROM experience_parts WHERE whole_id = $1 ORDER BY part_id', [WALL],
  )).rows.map(row => row.part_id);
}

/** The wall's records in itself of each source, by the source's scheme: what made its parts. */
async function records(): Promise<Array<{ scheme: string; part: number }>> {
  return (await pool.query<{ scheme: string; part: number }>(
    `SELECT s.id_scheme AS scheme, r.experience_id AS part FROM source_records r JOIN experience_sources s ON s.id = r.source_id
      WHERE r.whole_id = $1 ORDER BY r.experience_id`, [WALL],
  )).rows;
}

async function history(): Promise<Array<{ action: string; actor: string; curator_id: number | null; details: Record<string, unknown> }>> {
  return (await pool.query(
    'SELECT action, actor, curator_id, details FROM experience_curation_log WHERE experience_id = $1 ORDER BY id', [WALL],
  )).rows;
}

async function ground(): Promise<{ shape: string; pinned: boolean }> {
  return (await pool.query<{ shape: string; pinned: boolean }>(
    'SELECT shape, shape_pinned_by IS NOT NULL AS pinned FROM experiences WHERE id = $1', [WALL],
  )).rows[0];
}

/** Whether the wall's *Parts* section reads it as a confirmed series, and the places it still offers there. */
async function partsSection(): Promise<{ series: boolean; offered: number[] }> {
  const read = await listPlaceParts({ params: { id: WALL }, caller: admin() });
  return { series: read.series, offered: read.offered.map(row => row.place.id) };
}

const takeBack = async () => takeBackSeriesAnswer({
  params: { id: WALL },
  body: {
    answerLogId: (await pool.query<{ id: number }>(
      "SELECT max(id) AS id FROM experience_curation_log WHERE experience_id = $1 AND action = 'series_question_answered'", [WALL],
    )).rows[0].id,
  },
  caller: admin(),
});

describe('the World Heritage list answers a group of places (ADR-0260)', () => {
  it('makes the wall a group of its twelve listed stretches, one offered place of thirteen not on the list, naming no curator', async () => {
    const { components, offered } = await seed(12, 1);
    expect((await question()).offered_ids).toEqual(offered);

    expect(await answerSeriesFromTheList()).toBe(1);
    expect(await question()).toEqual({
      offered_ids: offered, answer: 'series', answered_by: null, answered_by_catalogue: true,
      answer_basis: { siteId: FRONTIERS, components: 12, offered: 13 }, member_ids: components, taken_back: false,
    });
    // Each part by the record of the statement naming it, never a curator's; the stray is no part.
    expect(await parts()).toEqual(components);
    expect(await records()).toEqual(components.map(part => ({ scheme: 'wikidata-statement', part })));
    // Nothing pinned: the stretches, kilometres apart, make it a place shown by its parts.
    expect(await ground()).toEqual({ shape: 'none', pinned: false });
    // A confirmed series by its answer: its Parts section offers the stray to add by hand.
    expect(await partsSection()).toEqual({ series: true, offered: [STRAYS[0]] });
    const [act] = await history();
    expect(act).toMatchObject({
      action: 'series_question_answered', actor: 'catalogue', curator_id: null,
      details: {
        answer: 'series', catalogue: 'world-heritage-list',
        basis: { siteId: FRONTIERS, siteName: 'Frontiers of the Roman Empire (fixture)', components: 12, offered: 13 },
      },
    });
    expect(act.details.members as unknown[]).toHaveLength(12);
    // Answered, it is neither asked again nor answered twice.
    await askSeriesQuestions(ALL);
    expect(await answerSeriesFromTheList()).toBe(0);
    expect(await history()).toHaveLength(1);
  });

  it('leaves nine stretches, every one listed, to a curator: fewer than ten offered', async () => {
    await seed(9);
    expect((await question()).offered_ids).toHaveLength(9);
    expect(await answerSeriesFromTheList()).toBe(0);
    expect(await question()).toMatchObject({ answer: null, answered_by_catalogue: false, answer_basis: null });
    expect(await parts()).toEqual([]);
  });

  it('leaves ten listed stretches among twelve offered places to a curator: under nine in ten', async () => {
    await seed(10, 2);
    expect(await answerSeriesFromTheList()).toBe(0);
    expect(await question()).toMatchObject({ answer: null, answered_by_catalogue: false });
    expect(await parts()).toEqual([]);
  });

  it("never answers over a curator's answer, nor a question a curator took back", async () => {
    await seed(12);
    await answerSeriesQuestionRoute({ params: { id: WALL }, body: { answer: 'not_series' }, caller: admin() });
    expect(await answerSeriesFromTheList()).toBe(0);
    expect(await question()).toMatchObject({ answer: 'not_series', answered_by: adminId, answered_by_catalogue: false });

    await takeBack();
    expect(await question()).toMatchObject({ answer: null, taken_back: true });
    await askSeriesQuestions(ALL);
    expect(await answerSeriesFromTheList()).toBe(0);
    expect(await question()).toMatchObject({ answer: null, answered_by_catalogue: false });
    expect(await parts()).toEqual([]);
  });

  it('writes nothing where the curator rules keep a stretch apart: the question waits for a curator', async () => {
    const { components } = await seed(12);
    // A stretch is already a whole above the wall: making it the wall's part would close a loop.
    await pool.query(
      `INSERT INTO source_records (experience_id, whole_id, source_id, external_id, admission, curated_fields, curation_state, published_at)
       VALUES ($1::int, $2::int, 11, 'curator-' || $3::int || '-1', 'admitted', ARRAY['admission']::varchar[], 'verified', NOW())`,
      [WALL, components[5], adminId],
    );
    expect(await answerSeriesFromTheList()).toBe(0);
    expect(await question()).toMatchObject({ answer: null, answered_by_catalogue: false });
    expect(await parts()).toEqual([]);
    expect(await records()).toEqual([]);
    expect(await history()).toEqual([]);
  });
});

describe("a group the list answers that is itself a part of the site (ADR-0263)", () => {
  /** The places a whole's "k of N" counts, and how many rows hold them: one each, the stretches being leaves. */
  const counted = async (whole: number) => {
    const rows = (await pool.query<{ place_id: number }>(
      'SELECT place_id FROM whole_counted_places WHERE whole_id = $1 ORDER BY place_id', [whole],
    )).rows.map(row => row.place_id);
    const n = (await pool.query<{ n: number | null }>(`SELECT ${leafCountSql('$1::int')} AS n`, [whole])).rows[0].n;
    return { rows, n };
  };
  const wholesOfWall = async () => (await pool.query<{ whole_id: number; reason: string }>(
    'SELECT whole_id, reason FROM experience_parts WHERE part_id = $1 ORDER BY whole_id', [WALL],
  )).rows;

  it("makes a section of the site by a statement a group of the site's own components, as the Limes is of the Frontiers' watchtowers", async () => {
    const { components } = await seed(12, 0, 'statement');
    expect(await wholesOfWall()).toEqual([{ whole_id: FRONTIERS, reason: 'wikidata_part_of' }]);
    expect(await answerSeriesFromTheList()).toBe(1);
    expect(await question()).toMatchObject({ answer: 'series', answered_by_catalogue: true, member_ids: components });
    expect(await parts()).toEqual(components);
    // Each stretch stays a component of the Frontiers and is a part of the wall too, by the statement naming it.
    const held = await pool.query<{ whole_id: number; reason: string }>(
      'SELECT whole_id, reason FROM experience_parts WHERE part_id = $1 ORDER BY whole_id', [components[0]],
    );
    expect(held.rows).toEqual([{ whole_id: FRONTIERS, reason: 'component' }, { whole_id: WALL, reason: 'wikidata_part_of' }]);
    // Counted once in each whole, never twice: the Frontiers read "of 12" over their list, the wall "of 12" over the stretches below it.
    expect(await counted(FRONTIERS)).toEqual({ rows: components, n: 12 });
    expect(await counted(WALL)).toEqual({ rows: components, n: 12 });
  });

  it("refuses a component of the site holding the site's other components, as Lokrum Island is never a part of the old town", async () => {
    const { offered } = await seed(12, 0, 'component');
    // Asked, and over the bar: only the rule keeps the list from answering it.
    expect((await question()).offered_ids).toEqual(offered);
    expect(await answerSeriesFromTheList()).toBe(0);
    expect(await question()).toMatchObject({ answer: null, answered_by_catalogue: false });
    expect(await parts()).toEqual([]);
    expect(await records()).toEqual([]);
    expect(await history()).toEqual([]);
  });
});

describe("taking back the World Heritage list's answer (ADR-0260)", () => {
  it('withdraws the parts it made and asks a curator again, and the list never answers it again', async () => {
    const { components } = await seed(12);
    await answerSeriesFromTheList();
    expect(await parts()).toEqual(components);

    expect(await takeBack()).toEqual({ experienceId: WALL, withdrawn: 12, shapeRestored: false });
    expect(await parts()).toEqual([]);
    expect(await records()).toEqual([]);
    expect(await ground()).toEqual({ shape: 'point', pinned: false });
    expect((await partsSection()).series).toBe(false);
    expect(await question()).toMatchObject({
      answer: null, answered_by: null, answered_by_catalogue: false, answer_basis: null, member_ids: null, taken_back: true,
    });
    const acts = await history();
    expect(acts.at(-1)).toMatchObject({
      action: 'series_question_taken_back', actor: 'curator', curator_id: adminId,
      details: { answer: 'series', askedAgain: true, catalogue: 'world-heritage-list' },
    });

    await askSeriesQuestions(ALL);
    expect(await answerSeriesFromTheList()).toBe(0);
    expect(await question()).toMatchObject({ answer: null, taken_back: true });
    expect(await parts()).toEqual([]);
  });

  it('never answers it again once the check has dropped the question and asked it anew', async () => {
    const { components } = await seed(12);
    await answerSeriesFromTheList();
    await takeBack();

    // A curator makes one stretch the wall's part by hand: a place with a part is not asked, so the check drops the question.
    const byHand = await pool.query<{ id: number }>(
      `INSERT INTO source_records (experience_id, whole_id, source_id, external_id, admission, curated_fields, curation_state, published_at)
       VALUES ($1::int, $2::int, 11, 'curator-' || $3::int || '-1', 'admitted', ARRAY['admission']::varchar[], 'verified', NOW())
       RETURNING id`,
      [components[0], WALL, adminId],
    );
    await askSeriesQuestions(ALL);
    expect(await question()).toBeUndefined();

    // The part goes again: the check asks the wall anew, on a row that holds no take-back.
    await pool.query('DELETE FROM source_records WHERE id = $1', [byHand.rows[0].id]);
    await askSeriesQuestions(ALL);
    expect(await question()).toMatchObject({ answer: null, taken_back: false });

    expect(await answerSeriesFromTheList()).toBe(0);
    expect(await question()).toMatchObject({ answer: null, answered_by_catalogue: false });
    expect(await parts()).toEqual([]);
    expect(await records()).toEqual([]);
  });
});
