import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { LIFE_HOMES_SOURCE_ID } from '@tyr/shared/commemorates';
import { FAMOUS_PEOPLES_PLACES_KIND_ID } from '@tyr/shared/placeTypes';
import { pool } from '../../db/index.js';
import { PLACE_END_FIRST, type RecordPeriods, type SourcedDate, type SourcedPeriod } from '../../db/placePeriodsWriter.js';
import { answerHeldPeriodUnderLock } from './heldPeriods.js';
import { addUnderLock } from './kindAddController.js';
import { answerStandingUnderLock, getExperienceStanding } from './standingController.js';
import { upsertExperienceRecord, type ExperienceUpsertParams } from '../../services/sync/experienceUpsert.js';
import type { LifetimeView } from '../../services/sync/lifetimeWrites.js';

/**
 * Whether a place stands is read by the role each kind offers it in (#3093,
 * ADR-0217 decisions 2 and 5), executed against PostgreSQL: the runs of
 * Places of worship and Archaeology read one item each their own way, the
 * place's standing is the union of their readings, and each membership keeps
 * its own where it differs.
 *
 * The fixtures are a temple destroyed as a temple and walked through as a
 * ruin (the Temple of Antoninus and Faustina in the Roman Forum, begun in
 * 142), a temple ended in 391 whose ruin is a site (the Serapeum of
 * Alexandria), and an odeon held with a gap of 1686 years (the Odeon of
 * Herodes Atticus), and a bunker built from 1943 that is a memorial since
 * 2015 (the Valentin submarine pens in Bremen), and a house where somebody
 * famous lived, destroyed in 1944. Item ids are the fixtures'
 * own, deleted before and after.
 */

const TEMPLE = 'Q9730931';
const SERAPEUM = 'Q9730932';
const ODEON = 'Q9730933';
const RODIN = 'Q9730934';
const KIOSK = 'Q9730935';
const PILLAR = 'Q9730936';
const VALENTIN = 'Q9730937';
const HOUSE = 'Q9730938';
const CURATOR_UUID = '3093a1b2-0000-4000-8000-000000003093';
const ARCHAEOLOGIST_UUID = '3093a1b2-0000-4000-8000-000000003094';
const MUSEUM_CURATOR_UUID = '3093a1b2-0000-4000-8000-000000003095';

const on = (year: number, rest: Partial<SourcedDate> = {}): SourcedDate => ({
  year, month: null, day: null, span: null, circa: false, property: 'P571', statement: null, ...rest,
});
const open = (from: SourcedDate | null): SourcedPeriod => ({ from, ended: false, until: null, ending: null, what: null });
const until = (from: SourcedDate | null, end: SourcedDate | null, ending: SourcedPeriod['ending'] = null): SourcedPeriod =>
  ({ from, ended: true, until: end, ending, what: null });

const TEMPLE_GONE: RecordPeriods = { stood: [until(on(142), null, 'destroyed')] };
const TEMPLE_RUIN: RecordPeriods = { stood: [open(on(142))] };
const SERAPEUM_STANDS: RecordPeriods = { stood: [open(on(-287))], used: [until(null, on(391, { property: 'P576' }))] };
const SERAPEUM_ENDED = [until(on(-287), on(391, { property: 'P576' }), 'destroyed')];
const ODEON_HELD: RecordPeriods = {
  stood: [until(on(161), on(267, { property: 'P793' }), 'destroyed'), open(on(1953, { property: 'P793' }))],
};

interface Source { id: number; kindId: number; wasGated: boolean }
const SOURCE_NAMES = {
  worship: 'Places of worship', archaeology: 'Archaeology', museum: 'Art Museums', monument: 'Monuments & memorials',
} as const;
const sources: Record<keyof typeof SOURCE_NAMES, Source> = {
  worship: { id: 0, kindId: 0, wasGated: false },
  archaeology: { id: 0, kindId: 0, wasGated: false },
  museum: { id: 0, kindId: 0, wasGated: false },
  monument: { id: 0, kindId: 0, wasGated: false },
};
const logs: number[] = [];
let curator = 0;

const params = (source: Source, qid: string): ExperienceUpsertParams => ({
  sourceId: source.id,
  externalId: qid,
  name: `Fixture ${qid}`,
  nameLocal: { en: `Fixture ${qid}` },
  subtitle: null,
  description: null,
  type: null,
  tags: [],
  lon: 12.4863,
  lat: 41.8919,
  imageUrl: null,
  metadata: { wikidataQid: qid },
});

/** One run of `source` reading `qid` as `view`, or reading no dates. */
async function run(source: Source, qid: string, view?: LifetimeView): Promise<number> {
  const logId = (await pool.query<{ id: number }>(
    `INSERT INTO experience_sync_logs (source_id, status, started_at, mode)
     VALUES ($1, 'running', NOW(), 'live') RETURNING id`, [source.id],
  )).rows[0].id;
  logs.push(logId);
  const lifetimes = view && new Map([[qid, view]]);
  return (await upsertExperienceRecord(params(source, qid), { syncLogId: logId, lifetimes })).experienceId;
}

/** Readers see the place: every membership of it is published. */
const publish = (placeId: number) => pool.query(
  "UPDATE source_records SET curation_state = 'verified', published_at = NOW() WHERE experience_id = $1 AND kind_id IS NOT NULL",
  [placeId],
);

/** What a reader is told of the place: its standing, each kind's own, whether a curator decided each, and whether it and each membership stand. */
async function standing(placeId: number) {
  const place = await pool.query<{ from_year: number | null; ended: boolean; until_year: number | null; curator: boolean }>(
    `SELECT from_year, ended, until_year, decided_by IS NOT NULL AS curator FROM place_periods
      WHERE experience_id = $1 AND kind_id IS NULL AND says = 'stood' ORDER BY ordinal`, [placeId],
  );
  const kinds = await pool.query<{ kind_id: number; from_year: number | null; ended: boolean; until_year: number | null; curator: boolean }>(
    `SELECT kind_id, from_year, ended, until_year, decided_by IS NOT NULL AS curator FROM place_periods
      WHERE experience_id = $1 AND kind_id IS NOT NULL AND says = 'stood' ORDER BY kind_id, ordinal`, [placeId],
  );
  const memberships = await pool.query<{ kind_id: number; gone: boolean }>(
    'SELECT kind_id, gone FROM source_records WHERE experience_id = $1 AND kind_id IS NOT NULL ORDER BY kind_id', [placeId],
  );
  const placeRow = await pool.query<{ gone: boolean }>('SELECT gone FROM experiences WHERE id = $1', [placeId]);
  return {
    place: place.rows,
    kinds: kinds.rows,
    gone: placeRow.rows[0].gone,
    goneIn: Object.fromEntries(memberships.rows.map((row) => [row.kind_id, row.gone])),
  };
}

/** The questions open on `source`'s record of `qid`: whether each is of the membership, and when it was asked. */
const questions = async (source: Source, qid: string) => (await pool.query<{ of_membership: boolean; says: string; asked_at: string; refused: boolean }>(
  `SELECT q.of_membership, q.says, q.asked_at::text AS asked_at, q.refused_at IS NOT NULL AS refused
     FROM record_period_questions q JOIN source_records m ON m.id = q.record_id
    WHERE m.source_id = $1 AND m.external_id = $2 AND q.asked_at IS NOT NULL ORDER BY q.of_membership, q.says`,
  [source.id, qid],
)).rows;

/** Who decided the place's own standing list: the curator's id, or null where no curator did. */
const placeDecidedBy = async (placeId: number) => (await pool.query<{ decided_by: number | null }>(
  "SELECT DISTINCT decided_by FROM place_periods WHERE experience_id = $1 AND kind_id IS NULL AND says = 'stood'", [placeId],
)).rows.map((row) => row.decided_by);

/**
 * How many scope questions `act` sends to the pool rather than through a client it holds: none may while one is held,
 * since a pool whose every client is held would wait on itself.
 */
async function scopeAsksOfThePool(act: () => Promise<unknown>): Promise<number> {
  const spy = vi.spyOn(pool, 'query');
  try {
    await act();
    return spy.mock.calls.filter(([sql]) => typeof sql === 'string' && sql.includes('curator_scoped_regions')).length;
  } finally {
    spy.mockRestore();
  }
}

const recordOf = async (source: Source, qid: string) => (await pool.query<{ id: number }>(
  'SELECT id FROM source_records WHERE source_id = $1 AND external_id = $2', [source.id, qid],
)).rows[0].id;

/** A curator's answer to the one question open on `source`'s record of `qid`. */
async function answer(source: Source, qid: string, placeId: number, said: 'yes' | 'no'): Promise<void> {
  const [question] = await questions(source, qid);
  const outcome = await answerHeldPeriodUnderLock(placeId, curator, null, {
    recordId: await recordOf(source, qid), ofMembership: question.of_membership, says: 'stood', answer: said,
    reasonCode: said === 'yes' ? 'place-history' : 'source-page', expected: { askedAt: question.asked_at },
  });
  expect(outcome.refusal).toBeUndefined();
}

async function clear(): Promise<void> {
  await pool.query(
    'DELETE FROM experiences WHERE id IN (SELECT experience_id FROM source_records WHERE external_id = ANY($1))',
    [[TEMPLE, SERAPEUM, ODEON, RODIN, KIOSK, PILLAR, VALENTIN, HOUSE]],
  );
  await pool.query('DELETE FROM experience_sync_changes WHERE sync_log_id = ANY($1)', [logs]);
  await pool.query('DELETE FROM experience_sync_logs WHERE id = ANY($1)', [logs]);
  logs.length = 0;
}

beforeEach(async () => {
  await clear();
  for (const [key, name] of Object.entries(SOURCE_NAMES) as [keyof typeof SOURCE_NAMES, string][]) {
    const row = (await pool.query<{ id: number; kind_id: number; requires_curation: boolean }>(
      'SELECT id, kind_id, requires_curation FROM experience_sources WHERE name = $1', [name],
    )).rows[0];
    if (!sources[key].id) sources[key] = { id: row.id, kindId: row.kind_id, wasGated: row.requires_curation };
    await pool.query('UPDATE experience_sources SET requires_curation = TRUE WHERE id = $1', [row.id]);
  }
  if (!curator) {
    curator = (await pool.query<{ id: number }>(
      `INSERT INTO users (uuid, display_name, role) VALUES ($1, 'A curator', 'curator')
       ON CONFLICT (uuid) DO UPDATE SET display_name = EXCLUDED.display_name RETURNING id`, [CURATOR_UUID],
    )).rows[0].id;
    // Every kind is in this curator's scope; the scoped ones are the specs' own (`scopedTo`).
    await pool.query('DELETE FROM curator_assignments WHERE user_id = $1', [curator]);
    await pool.query("INSERT INTO curator_assignments (user_id, scope_type, assigned_by) VALUES ($1, 'global', $1)", [curator]);
  }
});

/** A curator whose scope is one source: `uuid`'s account, made once. */
async function scopedTo(uuid: string, source: Source): Promise<number> {
  const id = (await pool.query<{ id: number }>(
    `INSERT INTO users (uuid, display_name, role) VALUES ($1, 'A scoped curator', 'curator')
     ON CONFLICT (uuid) DO UPDATE SET display_name = EXCLUDED.display_name RETURNING id`, [uuid],
  )).rows[0].id;
  await pool.query('DELETE FROM curator_assignments WHERE user_id = $1', [id]);
  await pool.query(
    "INSERT INTO curator_assignments (user_id, scope_type, source_id, assigned_by) VALUES ($1, 'source', $2, $3)",
    [id, source.id, curator],
  );
  return id;
}

afterAll(async () => {
  await clear();
  await pool.query('DELETE FROM experience_curation_log WHERE curator_id = $1', [curator]);
  // The scopes name the curator who assigned them: they go before the accounts.
  const accounts = [ARCHAEOLOGIST_UUID, MUSEUM_CURATOR_UUID, CURATOR_UUID];
  await pool.query('DELETE FROM curator_assignments WHERE user_id IN (SELECT id FROM users WHERE uuid = ANY($1))', [accounts]);
  await pool.query('DELETE FROM experience_curation_log WHERE curator_id IN (SELECT id FROM users WHERE uuid = ANY($1))', [accounts]);
  await pool.query('DELETE FROM users WHERE uuid = ANY($1)', [accounts]);
  for (const source of Object.values(sources)) {
    if (source.id) await pool.query('UPDATE experience_sources SET requires_curation = $2 WHERE id = $1', [source.id, source.wasGated]);
  }
  await pool.end();
});

describe('a place stands while any kind offers it as something still there (#3093)', () => {
  it('reads the Temple gone in Places of worship and standing in Archaeology, whichever run comes first', async () => {
    const results = [];
    for (const order of [['worship', 'archaeology'], ['archaeology', 'worship']] as const) {
      await clear();
      let placeId = 0;
      for (const key of order) placeId = await run(sources[key], TEMPLE, { place: key === 'worship' ? TEMPLE_GONE : TEMPLE_RUIN });
      results.push(await standing(placeId));
    }
    const { worship, archaeology } = sources;
    expect(results[0]).toEqual({
      place: [{ from_year: 142, ended: false, until_year: null, curator: false }],
      kinds: [{ kind_id: worship.kindId, from_year: 142, ended: true, until_year: null, curator: false }],
      gone: false,
      goneIn: { [worship.kindId]: true, [archaeology.kindId]: false },
    });
    expect(results[1]).toEqual(results[0]);
  });

  it('asks a curator before it reopens a Temple readers see gone, and keeps it gone in Places of worship on a yes', async () => {
    const { worship, archaeology } = sources;
    // As the catalogue holds it before #3093: both kinds read the building's end.
    await run(worship, TEMPLE, { place: TEMPLE_GONE });
    const placeId = await run(archaeology, TEMPLE, { place: TEMPLE_GONE });
    await publish(placeId);
    expect((await standing(placeId)).gone).toBe(true);

    await run(archaeology, TEMPLE, { place: TEMPLE_RUIN });
    expect(await standing(placeId)).toMatchObject({ gone: true, kinds: [] });
    expect((await questions(archaeology, TEMPLE)).map((q) => [q.of_membership, q.says])).toEqual([[false, 'stood']]);
    // Places of worship reads it gone again: nothing to ask, and nothing moves.
    await run(worship, TEMPLE, { place: TEMPLE_GONE });
    expect(await questions(worship, TEMPLE)).toEqual([]);

    await answer(archaeology, TEMPLE, placeId, 'yes');
    // The yes is Archaeology's, kept on its membership; the place stands by the union, no curator's list.
    expect(await standing(placeId)).toEqual({
      place: [{ from_year: 142, ended: false, until_year: null, curator: false }],
      kinds: [
        { kind_id: worship.kindId, from_year: 142, ended: true, until_year: null, curator: false },
        { kind_id: archaeology.kindId, from_year: 142, ended: false, until_year: null, curator: true },
      ],
      gone: false,
      goneIn: { [worship.kindId]: true, [archaeology.kindId]: false },
    });
    // The next runs of both kinds leave it so.
    await run(worship, TEMPLE, { place: TEMPLE_GONE });
    await run(archaeology, TEMPLE, { place: TEMPLE_RUIN });
    expect((await standing(placeId)).goneIn).toEqual({ [worship.kindId]: true, [archaeology.kindId]: false });
  });

  it('asks the Serapeum\'s end of 391 of Places of worship alone, and leaves it standing in Archaeology on a yes', async () => {
    const { worship, archaeology } = sources;
    await run(worship, SERAPEUM, { place: SERAPEUM_STANDS });
    const placeId = await run(archaeology, SERAPEUM, { place: SERAPEUM_STANDS });
    await publish(placeId);

    await run(worship, SERAPEUM, { place: SERAPEUM_STANDS, asked: SERAPEUM_ENDED });
    expect((await questions(worship, SERAPEUM)).map((q) => [q.of_membership, q.says])).toEqual([[true, 'stood']]);
    expect((await standing(placeId)).gone).toBe(false);

    await answer(worship, SERAPEUM, placeId, 'yes');
    expect(await standing(placeId)).toEqual({
      place: [{ from_year: -287, ended: false, until_year: null, curator: false }],
      kinds: [{ kind_id: worship.kindId, from_year: -287, ended: true, until_year: 391, curator: true }],
      gone: false,
      goneIn: { [worship.kindId]: true, [archaeology.kindId]: false },
    });
  });
});

describe('a curator\'s word on a kind\'s standing makes the place\'s the union again (#3093)', () => {
  /** The Serapeum offered in both kinds and seen, its end of 391 said yes to in Places of worship. */
  async function serapeumEndedInWorship(): Promise<number> {
    const { worship, archaeology } = sources;
    await run(worship, SERAPEUM, { place: SERAPEUM_STANDS });
    const placeId = await run(archaeology, SERAPEUM, { place: SERAPEUM_STANDS });
    await publish(placeId);
    await run(worship, SERAPEUM, { place: SERAPEUM_STANDS, asked: SERAPEUM_ENDED });
    await answer(worship, SERAPEUM, placeId, 'yes');
    return placeId;
  }

  it('reads the Serapeum gone once every kind\'s end of it is said yes to', async () => {
    const { worship, archaeology } = sources;
    const placeId = await serapeumEndedInWorship();
    await run(archaeology, SERAPEUM, { place: SERAPEUM_STANDS, asked: SERAPEUM_ENDED });
    expect((await questions(archaeology, SERAPEUM)).map((q) => [q.of_membership, q.refused])).toEqual([[true, false]]);

    await answer(archaeology, SERAPEUM, placeId, 'yes');
    expect(await standing(placeId)).toMatchObject({
      place: [{ from_year: -287, ended: true, until_year: 391, curator: false }],
      kinds: [
        { kind_id: worship.kindId, ended: true, until_year: 391, curator: true },
        { kind_id: archaeology.kindId, ended: true, until_year: 391, curator: true },
      ],
      gone: true,
      goneIn: { [worship.kindId]: true, [archaeology.kindId]: true },
    });
  });

  it('stands the Serapeum again in both kinds on the place\'s *It still stands*, as the curator\'s word on each', async () => {
    const { worship, archaeology } = sources;
    const placeId = await serapeumEndedInWorship();
    await run(archaeology, SERAPEUM, { place: SERAPEUM_STANDS, asked: SERAPEUM_ENDED });
    await answer(archaeology, SERAPEUM, placeId, 'yes');
    expect((await standing(placeId)).gone).toBe(true);

    const outcome = await answerStandingUnderLock(placeId, curator, null, { answer: 'stands', reasonCode: 'never-gone', expected: { gone: true } });
    expect(outcome).toEqual({ result: { experienceId: placeId, gone: false } });
    // The place stands in no kind no more: each kind's end is taken back with it, as the curator's.
    expect(await standing(placeId)).toEqual({
      place: [{ from_year: -287, ended: false, until_year: null, curator: true }],
      kinds: [
        { kind_id: worship.kindId, from_year: -287, ended: false, until_year: null, curator: true },
        { kind_id: archaeology.kindId, from_year: -287, ended: false, until_year: null, curator: true },
      ],
      gone: false,
      goneIn: { [worship.kindId]: false, [archaeology.kindId]: false },
    });
    const log = await pool.query<{ stands_in: number[] }>(
      "SELECT details->'standsIn' AS stands_in FROM experience_curation_log WHERE experience_id = $1 AND action = 'state_restored'", [placeId],
    );
    expect(log.rows).toEqual([{ stands_in: [worship.kindId, archaeology.kindId].sort((a, b) => a - b) }]);
  });

  it('opens only the kinds in the curator\'s scope on the place\'s *It still stands*, another kind\'s curator\'s word left as it is', async () => {
    const { worship, archaeology } = sources;
    const placeId = await serapeumEndedInWorship();
    await run(archaeology, SERAPEUM, { place: SERAPEUM_STANDS, asked: SERAPEUM_ENDED });
    await answer(archaeology, SERAPEUM, placeId, 'yes');
    const archaeologist = await scopedTo(ARCHAEOLOGIST_UUID, archaeology);

    let outcome: Awaited<ReturnType<typeof answerStandingUnderLock>> = {};
    // Each kind's scope is asked through the client that holds the place's lock.
    expect(await scopeAsksOfThePool(async () => {
      outcome = await answerStandingUnderLock(placeId, archaeologist, null, { answer: 'stands', reasonCode: 'never-gone', expected: { gone: true } });
    })).toBe(0);
    expect(outcome).toEqual({ result: { experienceId: placeId, gone: false } });
    expect(await standing(placeId)).toMatchObject({
      kinds: [
        { kind_id: worship.kindId, ended: true, until_year: 391, curator: true },
        { kind_id: archaeology.kindId, ended: false, until_year: null, curator: true },
      ],
      gone: false,
      goneIn: { [worship.kindId]: true, [archaeology.kindId]: false },
    });
  });

  it('stands a building whose museum and church both closed, both kinds still closed, and keeps it through either kind\'s run', async () => {
    const { museum, worship } = sources;
    const building = { stood: [open(on(1998))] };
    const closing = [until(on(1998), on(2016, { month: 8, day: 31, property: 'P576' }), 'closed')];
    await run(museum, RODIN, { place: building, membership: closing });
    const placeId = await run(worship, RODIN, { place: building });
    await publish(placeId);
    await answerStandingUnderLock(placeId, curator, null, {
      answer: 'gone', reasonCode: 'missing-from-rule', kindId: worship.kindId, expected: { gone: false },
      until: { year: 2020, month: null, day: null }, ending: 'closed',
    });
    // Each kind closed a use, not the building: the place stands, and no place's list ends closed.
    expect(await standing(placeId)).toMatchObject({
      place: [{ from_year: 1998, ended: false }], gone: false, goneIn: { [museum.kindId]: true, [worship.kindId]: true },
    });
    // Recorded demolished by mistake, then said to stand: it stands, and neither kind opens with it.
    await answerStandingUnderLock(placeId, curator, null, {
      answer: 'gone', reasonCode: 'missing-from-rule', expected: { gone: false }, until: { year: 2021, month: null, day: null }, ending: 'demolished',
    });
    expect((await standing(placeId)).gone).toBe(true);
    const outcome = await answerStandingUnderLock(placeId, curator, null, { answer: 'stands', reasonCode: 'never-gone', expected: { gone: true } });
    expect(outcome).toEqual({ result: { experienceId: placeId, gone: false } });
    const stands = {
      place: [{ from_year: 1998, ended: false, until_year: null, curator: true }],
      kinds: [
        { kind_id: museum.kindId, from_year: 1998, ended: true, until_year: 2016, curator: false },
        { kind_id: worship.kindId, from_year: 1998, ended: true, until_year: 2020, curator: true },
      ].sort((a, b) => a.kind_id - b.kind_id),
      gone: false,
      goneIn: { [museum.kindId]: true, [worship.kindId]: true },
    };
    expect(await standing(placeId)).toEqual(stands);
    // Either kind's run reads the building standing and its own closing: nothing moves.
    await run(museum, RODIN, { place: building, membership: closing });
    await run(worship, RODIN, { place: building });
    expect(await standing(placeId)).toEqual(stands);
  });

  it('refuses the place\'s *It still stands* where only a kind outside the curator\'s scope could stand, naming it', async () => {
    const { museum, worship } = sources;
    // A museum closed in 2016 in a building a Places of worship curator recorded destroyed in 2020.
    const building = [open(on(1998))];
    const closing = [until(on(1998), on(2016, { month: 8, day: 31, property: 'P576' }), 'closed')];
    await run(museum, RODIN, { place: { stood: building }, membership: closing });
    const placeId = await run(worship, RODIN, { place: { stood: building } });
    await publish(placeId);
    await answerStandingUnderLock(placeId, curator, null, {
      answer: 'gone', reasonCode: 'missing-from-rule', kindId: worship.kindId, expected: { gone: false },
      until: { year: 2020, month: null, day: null }, ending: 'destroyed',
    });
    const before = await standing(placeId);
    expect(before).toMatchObject({ gone: true, goneIn: { [museum.kindId]: true, [worship.kindId]: true } });
    // The museum's next run still reads the building open: its closing takes no part, and it neither reopens nor asks.
    await run(museum, RODIN, { place: { stood: building }, membership: closing });
    expect(await standing(placeId)).toEqual(before);
    expect(await questions(museum, RODIN)).toEqual([]);
    expect(await questions(worship, RODIN)).toEqual([]);

    const museumCurator = await scopedTo(MUSEUM_CURATOR_UUID, museum);
    const outcome = await answerStandingUnderLock(placeId, museumCurator, null, { answer: 'stands', reasonCode: 'never-gone', expected: { gone: true } });
    expect(outcome.refusal).toEqual({
      status: 409, gone: true, error: 'Places of worship still holds this place as gone. A curator of that kind answers first.',
    });
    expect(await standing(placeId)).toEqual(before);
  });

  it('leaves the Rodin Gallery\'s 1998 as it is where a kind that reads no dates of it runs beside its closed museum', async () => {
    const { museum, worship } = sources;
    const building = [open(on(1998))];
    const closing = [until(on(1998), on(2016, { month: 8, day: 31, property: 'P576' }), 'closed')];
    const placeId = await run(museum, RODIN, { place: { stood: building }, membership: closing });
    const before = await standing(placeId);
    expect(before).toMatchObject({ place: [{ from_year: 1998, ended: false }], gone: false });
    // The museum's closing takes no part, and Places of worship reads no dates, as the World Heritage run that finds
    // no item reads none: no kind takes part, gated or not, seen or not.
    for (const gated of [false, true]) {
      await pool.query('UPDATE experience_sources SET requires_curation = $2 WHERE id = $1', [worship.id, gated]);
      expect(await run(worship, RODIN, { place: {} })).toBe(placeId);
      expect((await standing(placeId)).place).toEqual(before.place);
      expect(await questions(worship, RODIN)).toEqual([]);
      await publish(placeId);
    }
    await run(worship, RODIN, { place: {} });
    expect((await standing(placeId)).place).toEqual(before.place);
    expect(await questions(worship, RODIN)).toEqual([]);
  });

  it('refuses a kind\'s answer under the lock where the curator\'s scope does not reach its source, whatever was read before', async () => {
    const { worship, archaeology } = sources;
    const placeId = await serapeumEndedInWorship();
    const archaeologist = await scopedTo(ARCHAEOLOGIST_UUID, archaeology);
    const before = await standing(placeId);
    // As though Places of worship's membership had been taken from the place and put back while the request was read.
    const outcome = await answerStandingUnderLock(placeId, archaeologist, null, {
      answer: 'stands', reasonCode: 'never-gone', kindId: worship.kindId, expected: { gone: true },
    });
    expect(outcome.refusal).toEqual({ status: 403, error: 'You do not have curator permissions for this experience' });
    expect(await standing(placeId)).toEqual(before);
  });

  it('writes the union over a place\'s list a curator decided as the curator who answered, never as the one before', async () => {
    const { archaeology } = sources;
    const placeId = await serapeumEndedInWorship();
    await run(archaeology, SERAPEUM, { place: SERAPEUM_STANDS, asked: SERAPEUM_ENDED });
    await answer(archaeology, SERAPEUM, placeId, 'yes');
    const archaeologist = await scopedTo(ARCHAEOLOGIST_UUID, archaeology);
    await answerStandingUnderLock(placeId, archaeologist, null, { answer: 'stands', reasonCode: 'never-gone', expected: { gone: true } });
    expect(await placeDecidedBy(placeId)).toEqual([archaeologist]);

    const outcome = await answerStandingUnderLock(placeId, curator, null, {
      answer: 'gone', reasonCode: 'missing-from-rule', kindId: archaeology.kindId, expected: { gone: false },
      until: { year: 391, month: null, day: null }, ending: 'destroyed',
    });
    expect(outcome.refusal).toBeUndefined();
    expect(await standing(placeId)).toMatchObject({ place: [{ from_year: -287, ended: true, until_year: 391, curator: true }], gone: true });
    expect(await placeDecidedBy(placeId)).toEqual([curator]);
  });

  it('ends the Rodin Gallery\'s building where a curator corrects its museum\'s closing to its destruction, and not on another closing', async () => {
    const { museum } = sources;
    const building = [open(on(1998))];
    const closing = [until(on(1998), on(2016, { month: 8, day: 31, property: 'P576' }), 'closed')];
    const placeId = await run(museum, RODIN, { place: { stood: building }, membership: closing });
    await publish(placeId);
    const correct = (year: number, ending: 'closed' | 'destroyed') => answerStandingUnderLock(placeId, curator, null, {
      answer: 'gone', reasonCode: 'place-history', kindId: museum.kindId, expected: { gone: true },
      until: { year, month: null, day: null }, ending,
    });

    expect((await correct(2017, 'closed')).refusal).toBeUndefined();
    expect(await standing(placeId)).toMatchObject({ place: [{ from_year: 1998, ended: false }], gone: false });

    expect((await correct(2020, 'destroyed')).refusal).toBeUndefined();
    expect(await standing(placeId)).toMatchObject({
      place: [{ from_year: 1998, ended: true, until_year: 2020, curator: true }],
      kinds: [{ kind_id: museum.kindId, ended: true, until_year: 2020, curator: true }],
      gone: true,
    });

    // Corrected again, the building's end moves with it: the place holds one end, the kind's.
    expect((await correct(2019, 'destroyed')).refusal).toBeUndefined();
    const destroyed2019 = await standing(placeId);
    expect(destroyed2019).toEqual({
      place: [{ from_year: 1998, ended: true, until_year: 2019, curator: true }],
      kinds: [{ kind_id: museum.kindId, from_year: 1998, ended: true, until_year: 2019, curator: true }],
      gone: true,
      goneIn: { [museum.kindId]: true },
    });

    // A closing says nothing of a building the kind's own word destroyed: that end is taken back first.
    expect((await correct(2017, 'closed')).refusal).toEqual({ status: 409, error: PLACE_END_FIRST, gone: true });
    expect(await standing(placeId)).toEqual(destroyed2019);
  });

  it('refuses a closing over the end its own run wrote of a place it alone offers, holding no list of its own', async () => {
    const { museum } = sources;
    const destroyed = [until(on(1998), on(2020, { property: 'P576' }), 'destroyed')];
    const placeId = await run(museum, RODIN, { place: { stood: destroyed } });
    await publish(placeId);
    const before = await standing(placeId);
    expect(before).toMatchObject({ place: [{ from_year: 1998, ended: true, until_year: 2020, curator: false }], kinds: [], gone: true });

    const outcome = await answerStandingUnderLock(placeId, curator, null, {
      answer: 'gone', reasonCode: 'place-history', kindId: museum.kindId, expected: { gone: true },
      until: { year: 2017, month: null, day: null }, ending: 'closed',
    });
    expect(outcome.refusal).toEqual({ status: 409, error: PLACE_END_FIRST, gone: true });
    expect(await standing(placeId)).toEqual(before);
  });

  it('corrects a museum\'s closing beside its building\'s own end: the Rodin Gallery closed in 2015, demolished in 2020', async () => {
    const { museum } = sources;
    const building = [open(on(1998))];
    const closing = [until(on(1998), on(2016, { month: 8, day: 31, property: 'P576' }), 'closed')];
    const placeId = await run(museum, RODIN, { place: { stood: building }, membership: closing });
    await publish(placeId);
    await answerStandingUnderLock(placeId, curator, null, {
      answer: 'gone', reasonCode: 'missing-from-rule', expected: { gone: false }, until: { year: 2020, month: null, day: null }, ending: 'demolished',
    });

    const outcome = await answerStandingUnderLock(placeId, curator, null, {
      answer: 'gone', reasonCode: 'place-history', kindId: museum.kindId, expected: { gone: true },
      until: { year: 2015, month: null, day: null }, ending: 'closed',
    });
    expect(outcome.refusal).toBeUndefined();
    expect(await standing(placeId)).toMatchObject({
      place: [{ from_year: 1998, ended: true, until_year: 2020, curator: true }],
      kinds: [{ kind_id: museum.kindId, ended: true, until_year: 2015, curator: true }],
      gone: true,
    });
  });

  it('asks a kind\'s reading no union with the other kind holds once readers see the place, and once', async () => {
    const { archaeology, monument } = sources;
    // One kind reads it from 1850 to a century around 1850 and since 2000; the other from a century around 1900 to 1900.
    const standsAgain = { stood: [until(on(1850), on(1850, { span: 'century', property: 'P576' }), 'destroyed'), open(on(2000))] };
    const ended = { stood: [until(on(1900, { span: 'century' }), on(1900, { property: 'P576' }), 'destroyed')] };
    await run(archaeology, KIOSK, { place: standsAgain });
    const placeId = await run(monument, KIOSK, { place: ended });
    // Unseen: the place keeps its list, the kind's reading is its own, and nothing is asked.
    expect(await standing(placeId)).toMatchObject({
      place: [{ from_year: 1850, until_year: 1850 }, { from_year: 2000, ended: false }],
      kinds: [{ kind_id: monument.kindId, from_year: 1900, ended: true, until_year: 1900 }],
      gone: false,
    });
    expect(await questions(monument, KIOSK)).toEqual([]);

    await publish(placeId);
    await run(monument, KIOSK, { place: ended });
    const [asked, ...more] = await questions(monument, KIOSK);
    expect(more).toEqual([]);
    expect(asked).toMatchObject({ of_membership: true, says: 'stood', refused: false });
    await run(monument, KIOSK, { place: ended });
    expect(await questions(monument, KIOSK)).toEqual([asked]);
    expect(await questions(archaeology, KIOSK)).toEqual([]);
  });

  it('leaves a museum closed as a museum on its building\'s *It still stands*: the Rodin Gallery', async () => {
    const { museum } = sources;
    const building = [open(on(1998))];
    const closing = [until(on(1998), on(2016, { month: 8, day: 31, property: 'P576' }), 'closed')];
    const placeId = await run(museum, RODIN, { place: { stood: building }, membership: closing });
    await publish(placeId);
    await answerStandingUnderLock(placeId, curator, null, {
      answer: 'gone', reasonCode: 'missing-from-rule', expected: { gone: false }, until: { year: 2020, month: null, day: null }, ending: 'demolished',
    });
    expect((await standing(placeId)).gone).toBe(true);

    await answerStandingUnderLock(placeId, curator, null, { answer: 'stands', reasonCode: 'never-gone', expected: { gone: true } });
    expect(await standing(placeId)).toMatchObject({
      kinds: [{ kind_id: museum.kindId, ended: true, until_year: 2016, curator: false }],
      gone: false,
      goneIn: { [museum.kindId]: true },
    });
  });

  it('leaves the place standing on a yes to the place\'s end while another kind stands', async () => {
    const { worship, archaeology } = sources;
    // Asked of the place while Places of worship alone offered it; Archaeology offers it since.
    const placeId = await run(worship, SERAPEUM, { place: SERAPEUM_STANDS });
    await publish(placeId);
    await run(worship, SERAPEUM, { place: SERAPEUM_STANDS, asked: SERAPEUM_ENDED });
    expect((await questions(worship, SERAPEUM)).map((q) => q.of_membership)).toEqual([false]);
    await run(archaeology, SERAPEUM, { place: SERAPEUM_STANDS });

    await answer(worship, SERAPEUM, placeId, 'yes');
    expect(await standing(placeId)).toEqual({
      place: [{ from_year: -287, ended: false, until_year: null, curator: false }],
      kinds: [{ kind_id: worship.kindId, from_year: -287, ended: true, until_year: 391, curator: true }],
      gone: false,
      goneIn: { [worship.kindId]: true, [archaeology.kindId]: false },
    });
  });

  it('stands the Serapeum again in Places of worship on *It still stands* there, Archaeology and the place unmoved', async () => {
    const { worship, archaeology } = sources;
    const placeId = await serapeumEndedInWorship();
    const said = { answer: 'stands' as const, reasonCode: 'never-gone' as const, kindId: worship.kindId };

    // The card drew the kind standing, or names a kind the place is not in: nothing is written.
    expect((await answerStandingUnderLock(placeId, curator, null, { ...said, expected: { gone: false } })).refusal)
      .toMatchObject({ status: 409, gone: true });
    expect((await answerStandingUnderLock(placeId, curator, null, { ...said, kindId: 999_999, expected: { gone: true } })).refusal)
      .toMatchObject({ status: 404 });
    expect((await standing(placeId)).goneIn).toEqual({ [worship.kindId]: true, [archaeology.kindId]: false });

    const outcome = await answerStandingUnderLock(placeId, curator, null, { ...said, expected: { gone: true } });
    expect(outcome).toEqual({ result: { experienceId: placeId, gone: false } });
    // The word is Places of worship's, kept on its membership though it says what the place says.
    expect(await standing(placeId)).toEqual({
      place: [{ from_year: -287, ended: false, until_year: null, curator: false }],
      kinds: [{ kind_id: worship.kindId, from_year: -287, ended: false, until_year: null, curator: true }],
      gone: false,
      goneIn: { [worship.kindId]: false, [archaeology.kindId]: false },
    });
    const log = await pool.query<{ action: string; kind_id: number | null }>(
      "SELECT action, kind_id FROM experience_curation_log WHERE experience_id = $1 AND action = 'state_restored'", [placeId],
    );
    expect(log.rows).toEqual([{ action: 'state_restored', kind_id: worship.kindId }]);
    // Taken back once, it is not taken back again.
    expect((await answerStandingUnderLock(placeId, curator, null, { ...said, expected: { gone: false } })).refusal)
      .toMatchObject({ status: 409, error: expect.stringContaining('Already answered') });
    // Archaeology's own end of 391 is still Archaeology's run's to ask, and Places of worship's is not asked again.
    await run(archaeology, SERAPEUM, { place: SERAPEUM_STANDS, asked: SERAPEUM_ENDED });
    expect((await questions(archaeology, SERAPEUM)).map((q) => [q.of_membership, q.refused])).toEqual([[true, false]]);
    await run(worship, SERAPEUM, { place: SERAPEUM_STANDS, asked: SERAPEUM_ENDED });
    expect((await questions(worship, SERAPEUM)).filter((q) => !q.refused)).toEqual([]);
  });

  it('ends the Serapeum again in Places of worship on *It no longer stands* there, Archaeology and the place unmoved', async () => {
    const { worship, archaeology } = sources;
    const placeId = await serapeumEndedInWorship();
    await answerStandingUnderLock(placeId, curator, null, {
      answer: 'stands', reasonCode: 'never-gone', kindId: worship.kindId, expected: { gone: true },
    });
    const ended = {
      answer: 'gone' as const, reasonCode: 'missing-from-rule' as const, kindId: worship.kindId,
      until: { year: 391, month: null, day: null }, ending: 'destroyed' as const,
    };

    // The card drew the kind gone: nothing is written.
    expect((await answerStandingUnderLock(placeId, curator, null, { ...ended, expected: { gone: true } })).refusal)
      .toMatchObject({ status: 409, gone: false });

    const outcome = await answerStandingUnderLock(placeId, curator, null, { ...ended, expected: { gone: false } });
    expect(outcome).toEqual({ result: { experienceId: placeId, gone: false } });
    // The kind's word is the curator's again, and the place stands in Archaeology as its source's.
    expect(await standing(placeId)).toEqual({
      place: [{ from_year: -287, ended: false, until_year: null, curator: false }],
      kinds: [{ kind_id: worship.kindId, from_year: -287, ended: true, until_year: 391, curator: true }],
      gone: false,
      goneIn: { [worship.kindId]: true, [archaeology.kindId]: false },
    });
    const log = await pool.query<{ action: string; kind_id: number | null }>(
      "SELECT action, kind_id FROM experience_curation_log WHERE experience_id = $1 AND action = 'marked_lost'", [placeId],
    );
    expect(log.rows).toEqual([{ action: 'marked_lost', kind_id: worship.kindId }]);
  });

  it('refuses *It still stands* in the one kind of a place whose own end holds: Nelson\'s Pillar in Monuments & memorials', async () => {
    const { monument } = sources;
    const placeId = await run(monument, PILLAR, { place: { stood: [until(on(1809), on(1966, { property: 'P576' }), 'destroyed')] } });
    await publish(placeId);
    const before = await standing(placeId);
    expect(before).toMatchObject({ gone: true, goneIn: { [monument.kindId]: true } });

    const outcome = await answerStandingUnderLock(placeId, curator, null, {
      answer: 'stands', reasonCode: 'never-gone', kindId: monument.kindId, expected: { gone: true },
    });
    expect(outcome.refusal).toMatchObject({ status: 409, gone: true, error: expect.stringContaining("Take back the place's end first") });
    expect(await standing(placeId)).toEqual(before);
    const log = await pool.query('SELECT 1 FROM experience_curation_log WHERE experience_id = $1 AND action = $2', [placeId, 'state_restored']);
    expect(log.rows).toEqual([]);
  });

  it('offers a kind\'s answers to a curator of its source alone, and its dates to every curator of the place', async () => {
    const { worship, archaeology } = sources;
    const placeId = await serapeumEndedInWorship();
    const archaeologist = await scopedTo(ARCHAEOLOGIST_UUID, archaeology);
    const read = async (caller: Pick<Express.User, 'id' | 'role'>) =>
      (await getExperienceStanding({ params: { id: placeId }, caller: caller as Express.User })).kinds
        .map(({ kindId, gone, canAnswer }) => ({ kindId, gone, canAnswer }));

    expect(await read({ id: archaeologist, role: 'curator' })).toEqual([{ kindId: worship.kindId, gone: true, canAnswer: false }]);
    // The place's scope is asked before a client is held, and each kind's through the client.
    expect(await scopeAsksOfThePool(() => read({ id: archaeologist, role: 'curator' }))).toBe(1);
    expect(await read({ id: curator, role: 'admin' })).toEqual([{ kindId: worship.kindId, gone: true, canAnswer: true }]);
  });

  it('keeps a curator\'s word on a museum alone in its kind on its membership, and its run does not ask the closing again', async () => {
    const { museum } = sources;
    // The Rodin Gallery in Seoul: its building stands, the museum closed on 31 August 2016.
    const building = [open(on(1998))];
    const closing = [until(on(1998), on(2016, { month: 8, day: 31, property: 'P576' }), 'closed')];
    const placeId = await run(museum, RODIN, { place: { stood: building }, membership: closing });
    await publish(placeId);
    expect((await standing(placeId)).goneIn).toEqual({ [museum.kindId]: true });

    const outcome = await answerStandingUnderLock(placeId, curator, null, {
      answer: 'stands', reasonCode: 'never-gone', kindId: museum.kindId, expected: { gone: true },
    });
    expect(outcome.refusal).toBeUndefined();
    expect(await standing(placeId)).toEqual({
      place: [{ from_year: 1998, ended: false, until_year: null, curator: false }],
      kinds: [{ kind_id: museum.kindId, from_year: 1998, ended: false, until_year: null, curator: true }],
      gone: false,
      goneIn: { [museum.kindId]: false },
    });
    await run(museum, RODIN, { place: { stood: building }, membership: closing });
    expect(await questions(museum, RODIN)).toEqual([]);
    expect((await standing(placeId)).goneIn).toEqual({ [museum.kindId]: false });
  });
});

describe('a kind that reads no dates of a place follows the others, whichever run comes first (#3093)', () => {
  it('reads a kiosk gone that Archaeology reads destroyed, whether the kind that reads nothing came before or after', async () => {
    const { archaeology, monument } = sources;
    const stands = { stood: [open(on(1900))] };
    const destroyed = { stood: [until(on(1900), on(1990, { property: 'P576' }), 'destroyed')] };
    const results = [];
    for (const nothingFirst of [true, false]) {
      await clear();
      await run(archaeology, KIOSK, { place: stands });
      if (nothingFirst) await run(monument, KIOSK, { place: {} });
      const placeId = await run(archaeology, KIOSK, { place: destroyed });
      if (!nothingFirst) await run(monument, KIOSK, { place: {} });
      results.push(await standing(placeId));
    }
    expect(results[0]).toEqual({
      place: [{ from_year: 1900, ended: true, until_year: 1990, curator: false }],
      kinds: [],
      gone: true,
      goneIn: { [archaeology.kindId]: true, [monument.kindId]: true },
    });
    expect(results[1]).toEqual(results[0]);
  });
});

describe('a membership that begins later than its place says nothing of the building (#3133)', () => {
  it('asks the Valentin pens\' memorial since 2015, and keeps the place from 1943 through the yes and every run after', async () => {
    const { archaeology, monument } = sources;
    const bunker = [open(on(1943))];
    const memorial = [open(on(2015, { property: 'P1619' }))];
    // A kind that reads no dates of the place offers it first, and readers see it.
    const placeId = await run(archaeology, VALENTIN, { place: {} });
    await publish(placeId);
    await run(monument, VALENTIN, { place: { stood: bunker }, membership: memorial });
    // A curator answers the memorial's start once its own membership is offered too.
    await publish(placeId);
    expect(await questions(monument, VALENTIN)).toEqual([expect.objectContaining({ of_membership: true, says: 'stood', refused: false })]);
    expect((await standing(placeId)).place).toEqual([{ from_year: 1943, ended: false, until_year: null, curator: false }]);
    expect((await standing(placeId)).kinds).toEqual([]);

    // A year typed before the bunker was built is refused, and moves nothing.
    const [question] = await questions(monument, VALENTIN);
    const early = await answerHeldPeriodUnderLock(placeId, curator, null, {
      recordId: await recordOf(monument, VALENTIN), ofMembership: true, says: 'stood', answer: 'yes',
      reasonCode: 'place-history', expected: { askedAt: question.asked_at }, from: { year: 1930, month: null, day: null },
    });
    expect(early.refusal).toMatchObject({ error: 'That year is before the place itself began. Choose a later year' });
    expect((await standing(placeId)).place).toEqual([{ from_year: 1943, ended: false, until_year: null, curator: false }]);

    await answer(monument, VALENTIN, placeId, 'yes');
    const settled = {
      place: [{ from_year: 1943, ended: false, until_year: null, curator: false }],
      kinds: [{ kind_id: monument.kindId, from_year: 2015, ended: false, until_year: null, curator: true }],
      gone: false,
      goneIn: { [archaeology.kindId]: false, [monument.kindId]: false },
    };
    expect(await standing(placeId)).toEqual(settled);
    // Neither kind's next run moves the place to 2015, nor asks again.
    await run(archaeology, VALENTIN, { place: {} });
    await run(monument, VALENTIN, { place: { stood: bunker }, membership: memorial });
    expect(await standing(placeId)).toEqual(settled);
    expect(await questions(monument, VALENTIN)).toEqual([]);
  });
});

describe('a gap of over a century the place holds unasked is asked once (#3093)', () => {
  it('asks the Odeon\'s 1686 years on its next run once readers see it, once, and not again after a no', async () => {
    const { archaeology } = sources;
    const placeId = await run(archaeology, ODEON, { place: ODEON_HELD });
    expect(await questions(archaeology, ODEON)).toEqual([]);
    await publish(placeId);

    await run(archaeology, ODEON, { place: ODEON_HELD });
    const [asked, ...more] = await questions(archaeology, ODEON);
    expect(more).toEqual([]);
    expect(asked).toMatchObject({ of_membership: false, says: 'stood', refused: false });
    await run(archaeology, ODEON, { place: ODEON_HELD });
    expect(await questions(archaeology, ODEON)).toEqual([asked]);

    await answer(archaeology, ODEON, placeId, 'no');
    await run(archaeology, ODEON, { place: ODEON_HELD });
    expect(await questions(archaeology, ODEON)).toMatchObject([{ asked_at: asked.asked_at, refused: true }]);
    expect((await standing(placeId)).place).toEqual([
      { from_year: 161, ended: true, until_year: 267, curator: false }, { from_year: 1953, ended: false, until_year: null, curator: false },
    ]);
  });

  it('asks the Odeon\'s 1686 years once where two kinds read them, and not again after a yes', async () => {
    const { archaeology, monument } = sources;
    await run(archaeology, ODEON, { place: ODEON_HELD });
    const placeId = await run(monument, ODEON, { place: ODEON_HELD });
    await publish(placeId);

    await run(archaeology, ODEON, { place: ODEON_HELD });
    expect((await questions(archaeology, ODEON)).map((q) => [q.of_membership, q.says])).toEqual([[false, 'stood']]);
    await answer(archaeology, ODEON, placeId, 'yes');
    await run(archaeology, ODEON, { place: ODEON_HELD });
    await run(monument, ODEON, { place: ODEON_HELD });
    expect(await questions(archaeology, ODEON)).toEqual([]);
    expect(await questions(monument, ODEON)).toEqual([]);
  });
});

describe('a famous person\'s place outlasts its building (ADR-0293 decision 8)', () => {
  const life: Source = { id: LIFE_HOMES_SOURCE_ID, kindId: FAMOUS_PEOPLES_PLACES_KIND_ID, wasGated: false };
  const DESTROYED: RecordPeriods = { stood: [until(on(1890), on(1944, { property: 'P576' }), 'destroyed')] };
  const STANDS = [{ from_year: 1890, ended: false, until_year: null, curator: false }];
  const goneInMonuments = (curatorSaid: boolean) =>
    [{ kind_id: sources.monument.kindId, from_year: 1890, ended: true, until_year: 1944, curator: curatorSaid }];

  it('opens the place again once the kind takes it in, and leaves it gone in Monuments, whichever run follows', async () => {
    const placeId = await run(sources.monument, HOUSE, { place: DESTROYED });
    await publish(placeId);
    expect((await standing(placeId)).gone).toBe(true);

    const preview = await upsertExperienceRecord(params(life, HOUSE), { dryRun: true });
    expect(preview.changeSet.changedFields.map(({ field }) => field)).toContain('stood');
    expect((await standing(placeId)).gone).toBe(true);

    const held = { place: STANDS, kinds: goneInMonuments(false), gone: false, goneIn: { [sources.monument.kindId]: true, [life.kindId]: false } };
    expect(await run(life, HOUSE)).toBe(placeId);
    expect(await standing(placeId)).toEqual(held);

    await run(sources.monument, HOUSE, { place: DESTROYED });
    await run(life, HOUSE);
    expect(await standing(placeId)).toEqual(held);
    expect(await questions(sources.monument, HOUSE)).toEqual([]);
    expect(await questions(life, HOUSE)).toEqual([]);
  });

  it('asks Monuments\' own end of it where the kind had the place first, and a yes ends it there alone', async () => {
    const placeId = await run(life, HOUSE);
    await run(sources.monument, HOUSE, { place: DESTROYED });
    await publish(placeId);
    await run(sources.monument, HOUSE, { place: DESTROYED });
    expect((await standing(placeId)).gone).toBe(false);
    expect(await questions(life, HOUSE)).toEqual([]);
    expect(await questions(sources.monument, HOUSE)).toMatchObject([{ of_membership: true, says: 'stood' }]);

    await answer(sources.monument, HOUSE, placeId, 'yes');
    const after = await standing(placeId);
    expect(after).toMatchObject({ place: STANDS, kinds: goneInMonuments(true), gone: false });
    expect(after.goneIn).toEqual({ [sources.monument.kindId]: true, [life.kindId]: false });
    await run(life, HOUSE);
    expect(await standing(placeId)).toEqual(after);
  });

  it.each([['a run', []], ['a curator', ['admission']]])('asks Monuments\' end of the place once %s takes it off the kind\'s list', async (_who, claimed) => {
    const placeId = await run(sources.monument, HOUSE, { place: DESTROYED });
    await run(life, HOUSE);
    await run(sources.monument, HOUSE, { place: DESTROYED });
    expect(await questions(sources.monument, HOUSE)).toEqual([]);
    await pool.query(
      `UPDATE source_records SET admission = 'refused', admission_code = 'not-in-run', admission_evidence = '{}'::jsonb, curated_fields = $2
        WHERE experience_id = $1 AND source_id = $3`, [placeId, claimed, life.id],
    );
    await run(sources.monument, HOUSE, { place: DESTROYED });
    expect(await questions(sources.monument, HOUSE)).toMatchObject([{ of_membership: false, says: 'stood' }]);
    await answer(sources.monument, HOUSE, placeId, 'yes');
    expect((await standing(placeId)).gone).toBe(true);
  });

  it('opens it where a curator puts the place into the kind', async () => {
    const placeId = await run(sources.monument, HOUSE, { place: DESTROYED });
    await publish(placeId);
    const added = await addUnderLock(placeId, curator, null, life.id, { kindId: life.kindId, reasonCode: 'missing-from-rule' });
    expect(added.refusal).toBeUndefined();
    expect(await standing(placeId)).toMatchObject({
      place: STANDS, gone: false, goneIn: { [sources.monument.kindId]: true, [life.kindId]: false },
    });
  });

  it('leaves a place a curator said is gone as the curator left it', async () => {
    const placeId = await run(sources.monument, HOUSE, { place: { stood: [open(on(1890))] } });
    await publish(placeId);
    const said = await answerStandingUnderLock(placeId, curator, null, { answer: 'gone', reasonCode: 'missing-from-rule', expected: { gone: false } });
    expect(said).not.toHaveProperty('refusal');
    await run(life, HOUSE);
    expect(await standing(placeId)).toMatchObject({ gone: true, goneIn: { [life.kindId]: true } });
  });
});
