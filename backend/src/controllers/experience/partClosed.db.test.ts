import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import type { z } from 'zod/v4';
import { inTransaction, pool } from '../../db/index.js';
import { lockExperience } from '../../db/experienceWriter.js';
import { CURATOR_SOURCE_ID } from '../../db/membership.js';
import { writeLinkPeriods } from '../../db/linkPeriodsWriter.js';
import { writeClosure, writePlacePeriods, type SourcedDate } from '../../db/placePeriodsWriter.js';
import { withdrawTimeProposals, writeTimeProposals, type ReadProposal } from '../../db/timeProposalWriter.js';
import { misfitFactsSql } from '../../db/visits.js';
import { readCatalogue } from '../../services/goldStandard/compare/catalogue.js';
import {
  closureChangeBodySchema, experiencesByRegionQuerySchema, seasonChangeBodySchema,
} from '../../types/index.js';
import { closureAssertions } from '../admin/dataAssertions/closureAssertions.js';
import { marksOf } from './closureMarks.js';
import { changePlaceClosure, changePlaceSeason, getPlaceClosures } from './closuresController.js';
import { getExperience, getExperiencesByRegion } from './experienceQueryController.js';
import { mergePlaces, undoMerge } from './placeMerge.js';
import { answerTimeProposalUnderLock, queryTimeProposals } from './timeProposals.js';

/**
 * A closure or a season of a named part of a place (#3378, ADR-0321), against
 * PostgreSQL: which rows a mark, a dated trip, a proposal and a comparison read
 * is a question only the database answers.
 *
 * The fixture is the Pyramid of Menkaure: open, with its inside closed. Ids are
 * the fixture's own, deleted before and after.
 */

const PYRAMID = 9919;
const TWIN = 9921;
const PLACES = [PYRAMID, TWIN];
const STATUE = 'Q9919-part-closed-fixture-work';
const USERS = ['00000000-0000-4000-8000-000000009919', '00000000-0000-4000-8000-000000009921'];
const INSIDE = 'the inside of the pyramid';
const THIS = new Date().getUTCFullYear();
const NEXT = THIS + 1;

let regionId = 0;
let adminId = 0;
let strangerId = 0;

const admin = () => ({ id: adminId, role: 'admin' }) as Express.User;
const at = (id: number) => ({ id });
const on = (year: number, month: number | null = null, day: number | null = null): SourcedDate =>
  ({ year, month, day, span: null, circa: false, property: null, statement: null });

async function clear(): Promise<void> {
  await pool.query('DELETE FROM experience_merges WHERE survivor_id = ANY($1) OR folded_id = ANY($1)', [PLACES]);
  await pool.query('UPDATE experiences SET merged_into_id = NULL WHERE id = ANY($1)', [PLACES]);
  await pool.query('DELETE FROM experience_curation_log WHERE experience_id = ANY($1)', [PLACES]);
  await pool.query('DELETE FROM experiences WHERE id = ANY($1)', [PLACES]);
  await pool.query('DELETE FROM treasures WHERE external_id = $1', [STATUE]);
  await pool.query('DELETE FROM users WHERE uuid = ANY($1)', [USERS]);
}

async function place(id: number, name: string, source: string): Promise<void> {
  await pool.query(
    'INSERT INTO experiences (id, name, location) VALUES ($1, $2, ST_SetSRID(ST_MakePoint(31.1281, 29.9725), 4326))', [id, name],
  );
  await pool.query(
    `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at, admission)
     SELECT $1, s.kind_id, s.id, $2, 'auto', NOW(), 'admitted' FROM experience_sources s WHERE s.name = $3`,
    [id, `Q${id}001`, source],
  );
}

const user = async (uuid: string, name: string, role: string): Promise<number> => (await pool.query<{ id: number }>(
  'INSERT INTO users (uuid, display_name, role) VALUES ($1, $2, $3) RETURNING id', [uuid, name, role],
)).rows[0].id;

/** What the curator's form sends, held to the schema the route holds it to. */
const closure = (body: z.input<typeof closureChangeBodySchema>, caller = admin(), id = PYRAMID) =>
  changePlaceClosure({ params: at(id), body: closureChangeBodySchema.parse(body), caller });
const season = (body: z.input<typeof seasonChangeBodySchema>, caller = admin(), id = PYRAMID) =>
  changePlaceSeason({ params: at(id), body: seasonChangeBodySchema.parse(body), caller });

const closeThe = (part: string | null, over: Partial<{ from: object | null; until: object | null; why: 'renovation' | 'repair' | null }> = {}) =>
  closure({ act: 'add', part, from: null, until: null, why: null, reasonCode: 'own-website', ...over } as z.input<typeof closureChangeBodySchema>);
const openFor = (part: string | null, fromMonth: number, untilMonth: number, shifts = false) =>
  season({ act: 'add', part, fromMonth, untilMonth, shifts, reasonCode: 'own-website' });

const held = async (id = PYRAMID) => getPlaceClosures({ params: at(id), caller: admin() });
const card = async () => getExperience({ params: at(PYRAMID), caller: undefined });
const row = async () => (await getExperiencesByRegion({
  params: { regionId }, query: experiencesByRegionQuerySchema.parse({ includeChildren: 'false' }), caller: undefined,
})).experiences.find((one) => one.id === PYRAMID);
const logged = async () => (await pool.query<{ action: string; reason_code: string; details: Record<string, unknown> }>(
  'SELECT action, reason_code, details FROM experience_curation_log WHERE experience_id = $1 ORDER BY id', [PYRAMID],
)).rows;

const proposal = (over: Partial<ReadProposal>): ReadProposal => ({
  experienceId: PYRAMID, what: 'closure', from: null, until: null, seasonFromMonth: null, seasonUntilMonth: null,
  osmRef: 'way/9919', openingHours: 'off', osmName: null, osmDescription: null,
  layerAsOf: '2026-12-20T00:00:00Z', fingerprint: 'way/9919:off', ...over,
});
const asked = async () => (await queryTimeProposals([PYRAMID], {
  params: [adminId], membershipSourceFilter: '', membershipScopeFilter: 'TRUE',
})).rows.map(({ time_proposal: one }) => one as { proposalId: number; what: string });

/** The statue seen at the pyramid, by its link. */
async function statue(): Promise<number> {
  const work = (await pool.query<{ id: number }>(
    "INSERT INTO treasures (external_id, name, treasure_type, curation_state) VALUES ($1, 'A statue', 'sculpture', 'verified') RETURNING id", [STATUE],
  )).rows[0].id;
  const link = (await pool.query<{ id: number }>(
    "INSERT INTO experience_treasures (experience_id, treasure_id, curation_state) VALUES ($1, $2, 'verified') RETURNING id", [PYRAMID, work],
  )).rows[0].id;
  await inTransaction(async (client) => {
    const locked = await lockExperience(client, PYRAMID);
    await writeLinkPeriods(client, locked!.lock, link, [{ from: on(1950), ended: true, until: on(2024, 12, 31), ending: 'lost' }],
      { sourceId: CURATOR_SOURCE_ID, decidedBy: adminId });
  });
  return link;
}

/** What a sighting of the link's work in `year` is told by, or null where it fits. */
const misfit = async (link: number, year: number) => (await pool.query<{ facts: { cause: string; closure: { from: { year: number } } | null } | null }>(
  `SELECT ${misfitFactsSql('NULL::int', '$1::int', 'day_index($2::int, 1, 1)', 'day_index($2::int, 12, 31)')} AS facts`, [link, year],
)).rows[0].facts;

beforeEach(async () => {
  await clear();
  regionId = (await pool.query<{ id: number }>('SELECT id FROM regions ORDER BY id LIMIT 1')).rows[0].id;
  adminId = await user(USERS[0], 'An admin', 'admin');
  strangerId = await user(USERS[1], 'A curator of no region', 'curator');
  await place(PYRAMID, 'Pyramid of Menkaure (part closed fixture)', 'Archaeology');
  await pool.query("INSERT INTO experience_regions (experience_id, region_id, assignment_type) VALUES ($1, $2, 'manual')", [PYRAMID, regionId]);
});

afterAll(async () => {
  await clear();
  await pool.end();
});

describe('a closed part never marks the place closed (ADR-0321 decision 2)', () => {
  it('leaves the row of a list today and as of a past year, and the mark of the card, open', async () => {
    await closeThe(INSIDE, { from: { year: 2020, month: null, day: null }, why: 'repair' });
    expect((await row())?.closure).toBeUndefined();
    expect((await marksOf([PYRAMID], { year: 2022 })).get(PYRAMID)?.closure ?? null).toBeNull();
    const read = await card();
    expect(read.closure).toBeNull();
    expect(read.part_closures).toEqual([{ part: INSIDE, until: null, why: 'repair' }]);
    // The place itself closed as well: its own mark, beside the part's line.
    await closeThe(null, { from: { year: 2021, month: null, day: null }, until: { year: NEXT, month: null, day: null } });
    expect((await row())?.closure).toEqual({ until: { year: NEXT, month: null, day: null }, why: null });
    expect((await marksOf([PYRAMID], { year: 2022 })).get(PYRAMID)?.closure?.until?.year).toBe(NEXT);
    expect((await card()).part_closures).toHaveLength(1);
  });

  it("reads a part's season as no season of the place, on a list or its card", async () => {
    await openFor('the palace', 4, 10);
    expect((await row())?.season).toBeUndefined();
    const read = await card();
    expect(read.season).toBeNull();
    expect(read.part_seasons).toEqual([{ part: 'the palace', from_month: 4, until_month: 10, shifts: false }]);
  });

  it("says on the card what is in force today alone: no part's closure that is over or still to come", async () => {
    await closeThe('the south wing', { from: { year: NEXT, month: 3, day: null }, until: { year: NEXT, month: 6, day: null } });
    await inTransaction(async (client) => {
      const locked = await lockExperience(client, PYRAMID);
      await writeClosure(client, locked!.lock, null,
        { from: on(2019), ended: true, until: on(2020), ending: null, what: null, part: INSIDE }, adminId);
    });
    expect((await card()).part_closures).toEqual([]);
    expect((await held()).closures.map(({ part, inForce, ahead }) => ({ part, inForce, ahead }))).toEqual([
      { part: INSIDE, inForce: false, ahead: false }, { part: 'the south wing', inForce: false, ahead: true },
    ]);
  });
});

describe("a dated sighting is held to the place's closures alone (ADR-0225 decision 43)", () => {
  it('fits a year in which a part was closed, and is told of the one closure of the place', async () => {
    const link = await statue();
    await closeThe(INSIDE, { from: { year: 2010, month: null, day: null }, why: 'repair' });
    expect((await pool.query('SELECT venue_closed_on($1, day_index(2022, 6, 1)) AS shut', [PYRAMID])).rows).toEqual([{ shut: false }]);
    expect(await misfit(link, 2022)).toBeNull();
    // Refused for another reason, it is told of no part's closure.
    expect(await misfit(link, 2025)).toMatchObject({ cause: 'link', closure: null });

    // Closed whole in 2022 too: the refusal names that closure, though the part's meets the same days.
    await inTransaction(async (client) => {
      const locked = await lockExperience(client, PYRAMID);
      await writeClosure(client, locked!.lock, null,
        { from: on(2021), ended: true, until: on(2023), ending: null, what: 'renovation' }, adminId);
    });
    expect(await misfit(link, 2022)).toMatchObject({ cause: 'closed', closure: { from: { year: 2021 } } });
  });
});

describe('a curator enters, corrects and ends one by hand (ADR-0321 decision 4)', () => {
  it('enters a closure of a part, corrects which part and since when, and ends it, each logged with its part', async () => {
    await closeThe(`  ${INSIDE} `, { from: { year: 2024, month: 5, day: null }, why: 'renovation' });
    const [entered] = (await held()).closures;
    expect(entered).toMatchObject({
      part: INSIDE, from: { year: 2024, month: 5 }, until: null, why: 'renovation', inForce: true, readFrom: null, decidedByYou: true,
    });

    await closure({
      act: 'correct', closureId: entered.id, part: 'the burial chamber', from: null, why: 'renovation',
      until: { year: NEXT, month: 3, day: null }, reasonCode: 'official-notice',
    });
    expect((await held()).closures).toMatchObject([{ id: entered.id, part: 'the burial chamber', from: null, until: { year: NEXT, month: 3 } }]);
    // A correction that names neither keeps them.
    await closure({ act: 'correct', closureId: entered.id, why: null, until: null, reasonCode: 'own-website' });
    expect((await held()).closures).toMatchObject([{ part: 'the burial chamber', until: null, why: null }]);

    await closure({ act: 'end', closureId: entered.id, reasonCode: 'reopened' });
    expect((await card()).part_closures).toEqual([]);
    expect((await held()).closures).toMatchObject([{ id: entered.id, part: 'the burial chamber', inForce: false }]);
    await closure({ act: 'end', closureId: entered.id, reasonCode: 'never-closed' });
    expect((await held()).closures).toEqual([]);

    const log = await logged();
    expect(log.map(({ action }) => action)).toEqual(Array(5).fill('closure_changed'));
    expect(log.map(({ details }) => [details.act, details.part, details.closureId])).toEqual([
      ['add', INSIDE, entered.id], ['correct', 'the burial chamber', entered.id], ['correct', 'the burial chamber', entered.id],
      ['end', 'the burial chamber', entered.id], ['end', 'the burial chamber', entered.id],
    ]);
    expect(log[0]).toMatchObject({ reason_code: 'own-website', details: { from: { year: 2024, month: 5, day: null }, why: 'renovation' } });
  });

  it("numbers a part's closure with the place's own, and corrects and removes each by its id alone", async () => {
    await closeThe(null);
    await closeThe(INSIDE);
    await closeThe(null, { why: 'repair' });
    const ordinals = async () => (await pool.query<{ ordinal: number; part: string | null }>(
      "SELECT ordinal, part FROM place_periods WHERE experience_id = $1 AND says = 'closed' ORDER BY ordinal", [PYRAMID],
    )).rows;
    expect(await ordinals()).toEqual([{ ordinal: 1, part: null }, { ordinal: 2, part: INSIDE }, { ordinal: 3, part: null }]);
    const inside = (await held()).closures.find(({ part }) => part === INSIDE)!;
    await closure({ act: 'end', closureId: inside.id, reasonCode: 'never-closed' });
    expect(await ordinals()).toEqual([{ ordinal: 1, part: null }, { ordinal: 3, part: null }]);
  });

  it('refuses a closure already over, an end before its start, and a part with no words', async () => {
    await expect(closeThe(INSIDE, { until: { year: 2020, month: null, day: null } })).rejects.toMatchObject({ statusCode: 400 });
    await expect(closeThe(INSIDE, { from: { year: NEXT + 1, month: null, day: null }, until: { year: NEXT, month: null, day: null } }))
      .rejects.toMatchObject({ statusCode: 400, body: { error: 'That end comes before the closure begins. Choose another' } });
    for (const part of ['   ', 'x'.repeat(101)]) {
      expect(closureChangeBodySchema.safeParse({ act: 'add', part, from: null, until: null, why: null, reasonCode: 'other' }).success).toBe(false);
    }
    expect((await held()).closures).toEqual([]);
    expect(await logged()).toEqual([]);
  });

  it('holds one season for the place and one for each part, and corrects and removes each', async () => {
    await openFor(null, 5, 9);
    await openFor('the palace', 4, 10);
    await expect(openFor(null, 6, 8)).rejects.toMatchObject({ statusCode: 409, body: { error: 'This place already has a season. Correct that one' } });
    await expect(openFor('The Palace', 6, 8)).rejects.toMatchObject({ statusCode: 409, body: { error: 'That part already has a season. Correct that one' } });
    const [whole, palace] = (await held()).seasons;
    await expect(season({ act: 'correct', seasonId: palace.id, part: null, fromMonth: 4, untilMonth: 10, shifts: false, reasonCode: 'own-website' }))
      .rejects.toMatchObject({ statusCode: 409 });
    await season({ act: 'correct', seasonId: palace.id, fromMonth: 4, untilMonth: 11, shifts: true, reasonCode: 'own-website' });
    expect((await held()).seasons).toMatchObject([
      { id: whole.id, part: null, fromMonth: 5, untilMonth: 9 }, { id: palace.id, part: 'the palace', fromMonth: 4, untilMonth: 11, shifts: true },
    ]);
    await season({ act: 'remove', seasonId: palace.id, reasonCode: 'no-longer-seasonal' });
    expect((await held()).seasons).toMatchObject([{ id: whole.id }]);
    expect((await logged()).map(({ action, details }) => [action, details.act, details.part])).toEqual([
      ['season_changed', 'add', null], ['season_changed', 'add', 'the palace'],
      ['season_changed', 'correct', 'the palace'], ['season_changed', 'remove', 'the palace'],
    ]);
  });

  it('takes no word from a curator the place is out of scope for', async () => {
    const stranger = { id: strangerId, role: 'curator' } as Express.User;
    await expect(closure({ act: 'add', part: INSIDE, from: null, until: null, why: null, reasonCode: 'own-website' }, stranger))
      .rejects.toMatchObject({ statusCode: 403 });
    await expect(season({ act: 'add', part: null, fromMonth: 5, untilMonth: 9, shifts: false, reasonCode: 'own-website' }, stranger))
      .rejects.toMatchObject({ statusCode: 403 });
    expect(await held()).toEqual({ closures: [], seasons: [] });
  });
});

describe("OpenStreetMap's proposals are of the whole place (ADR-0321 decision 6)", () => {
  const seasonal = proposal({ what: 'season', seasonFromMonth: 5, seasonUntilMonth: 9, openingHours: 'Oct-Apr off', fingerprint: 'way/9919:season' });

  it("asks and answers them beside a part's closure and season, which stay as they are", async () => {
    await closeThe(INSIDE, { why: 'repair' });
    await openFor('the palace', 4, 10);
    await openFor(null, 6, 8);
    const parts = async () => {
      const { closures, seasons } = await held();
      return [...closures, ...seasons].filter(({ part }) => part !== null);
    };
    const before = await parts();
    expect(before).toHaveLength(2);

    // The run's pass proposes, takes back what the object no longer says, and proposes again.
    await writeTimeProposals(pool, [proposal({}), seasonal], null);
    expect((await asked()).map(({ what }) => what)).toEqual(['closure', 'season']);
    expect(await withdrawTimeProposals(pool, [PYRAMID], [])).toBe(2);
    expect(await writeTimeProposals(pool, [proposal({}), seasonal], null)).toBe(2);
    expect(await parts()).toEqual(before);

    for (const { proposalId } of await asked()) {
      expect((await answerTimeProposalUnderLock(PYRAMID, adminId, null, { proposalId, answer: 'yes', reasonCode: 'own-website' })).refusal).toBeUndefined();
    }
    expect(await parts()).toEqual(before);
    const after = await held();
    expect(after.closures.filter(({ part }) => part === null)).toMatchObject([{ inForce: true, readFrom: { osmRef: 'way/9919' } }]);
    // The yes to a season replaced the place's own, and that alone.
    expect(after.seasons.filter(({ part }) => part === null)).toMatchObject([{ fromMonth: 5, untilMonth: 9 }]);
  });
});

describe('what else reads a closure', () => {
  it("is not compared with the gold standard as the place's", async () => {
    const statements = async () => {
      const client = await pool.connect();
      try {
        const subjects = await readCatalogue(client, { box: [0, 0, 0, 0], wikidata: [`Q${PYRAMID}001`], whc: [], osm: [] }, new Map());
        return subjects.find(({ id, name }) => id === PYRAMID && name.startsWith('Pyramid'))!.statements;
      } finally {
        client.release();
      }
    };
    await closeThe(INSIDE);
    await openFor('the palace', 4, 10);
    expect(await statements()).not.toHaveProperty('closure');
    expect(await statements()).not.toHaveProperty('season');
    await closeThe(null);
    await openFor(null, 5, 9);
    expect((await statements()).closure).toHaveLength(1);
    expect((await statements()).season).toEqual([{ value: 'open:05/09' }]);
  });

  it('is asked about again after six months, by its part', async () => {
    await closeThe(INSIDE);
    await closeThe(null);
    await pool.query("UPDATE place_periods SET decided_at = now() - interval '7 months', updated_at = clock_timestamp() WHERE experience_id = $1", [PYRAMID]);
    const [check] = closureAssertions;
    const rows = (await pool.query<Record<string, unknown>>((check as { sql: string }).sql)).rows.filter((one) => one.experience_id === PYRAMID);
    const lines = rows.map((one) => (check as { describe: (row: Record<string, unknown>) => string }).describe(one));
    expect(lines.some((line) => line.startsWith(`Pyramid of Menkaure (part closed fixture): ${INSIDE}, closed with no end since`))).toBe(true);
    expect(lines.some((line) => line.startsWith('Pyramid of Menkaure (part closed fixture): closed with no end since'))).toBe(true);
  });

  it('keeps its part through a merge of the place into another and the undo of it', async () => {
    await place(TWIN, 'Pyramid of Menkaure (part closed fixture)', 'Places of worship');
    await closeThe(INSIDE, { why: 'repair' });
    await openFor('the palace', 4, 10);
    const before = await held();
    const merged = await mergePlaces({ survivorId: TWIN, foldedId: PYRAMID, mergedBy: adminId, reason: 'curator' });
    expect(merged.refusal).toBeUndefined();
    // What the place holds of itself stays on its own row, folded: only what its kinds hold moves.
    expect(await held(TWIN)).toEqual({ closures: [], seasons: [] });
    expect((await undoMerge(merged.result!.mergeId, adminId)).refusal).toBeUndefined();
    expect(await held()).toEqual(before);
    expect((await card()).part_closures).toEqual([{ part: INSIDE, until: null, why: 'repair' }]);
  });

  it('is written back with its part by a write of the whole list, and on a closure alone', async () => {
    await inTransaction(async (client) => {
      const locked = await lockExperience(client, PYRAMID);
      const by = { sourceId: CURATOR_SOURCE_ID, decidedBy: adminId };
      const open = { from: on(2024), ended: false, until: null, ending: null, what: null };
      await writePlacePeriods(client, locked!.lock, 'closed', [{ ...open, part: INSIDE }], by);
      await expect(writePlacePeriods(client, locked!.lock, 'stood', [{ ...open, part: INSIDE }], by)).rejects.toThrow(/only a closure holds for a part/);
    });
    expect((await held()).closures).toMatchObject([{ part: INSIDE }]);
    await expect(pool.query("UPDATE place_periods SET part = ' ', updated_at = clock_timestamp() WHERE experience_id = $1", [PYRAMID]))
      .rejects.toMatchObject({ constraint: 'place_periods_part_of_closure' });
  });
});
