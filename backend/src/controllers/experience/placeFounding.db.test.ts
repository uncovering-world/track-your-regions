import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { PLACE_RUINED } from '@tyr/shared/lifetime';
import { inTransaction, pool } from '../../db/index.js';
import { lockExperience } from '../../db/experienceWriter.js';
import { setPlaceStanding, writeConditions, writePlacePeriods, type SourcedDate, type SourcedPeriod } from '../../db/placePeriodsWriter.js';
import { CURATOR_SOURCE_ID } from '../../db/membership.js';
import { writeLifetime } from '../../services/sync/lifetimeWrites.js';
import type { DatedFactChange } from '../../types/index.js';
import { changeDatedFact, getDatedFacts } from './datedFactsController.js';

/**
 * A curator's founding outlives the next run (#3174, ADR-0217 decision 3),
 * executed against PostgreSQL, since whether the run keeps it is read from
 * the place's claim and its periods together under the lock.
 *
 * The Gemäldegalerie's item is read with its founding misstated as 1930, and
 * the curator gives 1830, the year it opened in the Altes Museum. A place
 * read as an institution that is not one has its founding taken off: the
 * Uffizi's building stands from 1560, and the run, which reads the same item
 * again, puts no founding back. Ids and items are the fixture's own.
 */

const GALLERY = 9484;
const UFFIZI = 9485;
const PLACES = [GALLERY, UFFIZI];
const USER_UUID = '00000000-0000-4000-8000-000000009484';

let userId = 0;
let runSource = 0;

const year = (y: number, property = 'P571'): SourcedDate => ({ year: y, month: null, day: null, span: null, circa: false, property, statement: null });
const open = (from: SourcedDate): SourcedPeriod => ({ from, ended: false, until: null, ending: null, what: null });
const shown = (y: number) => ({ year: y, month: null, day: null, span: null, circa: false });

const caller = () => ({ id: userId, role: 'admin' }) as Express.User;
const since = <Day>(from: Day) => ({ from, ended: false, until: null });
/** The curator's word on a founding, against the one their form showed: the year they give, or none to take it off. */
const setFounding = (id: number, now: number | null, saw: number, reasonCode: DatedFactChange['reasonCode'] = 'place-history') => {
  const act = { fact: 'founded' as const, seen: since(shown(saw)), reasonCode };
  return changeDatedFact({
    params: { id }, caller: caller(),
    body: now === null ? { ...act, act: 'remove' } : { ...act, act: 'change', period: since({ year: now, month: null, day: null }) },
  });
};

/** The run reads the place's item: founded in one year and standing from it, or from its building's own, through the gate on a place readers see. */
async function runReads(id: number, from: number, stoodFrom = from, property?: string): Promise<void> {
  await inTransaction(async (client) => {
    const locked = await lockExperience(client, id);
    const record = await client.query<{ id: number; kindId: number }>(
      'SELECT id, kind_id AS "kindId" FROM source_records WHERE experience_id = $1 AND source_id = $2', [id, runSource],
    );
    await writeLifetime(client, locked!.lock, record.rows[0], { place: { stood: [open(year(stoodFrom, property))], founded: [open(year(from, property))] } }, {
      sourceId: runSource, gated: true, held: true,
    });
  });
}

/** The place's own lists, by what each says: the first year, and whose word it is. */
async function lists(id: number) {
  const { rows } = await pool.query<{ says: string; from_year: number | null; source_id: number; decided_by: number | null }>(
    `SELECT says, from_year, source_id, decided_by FROM place_periods
      WHERE experience_id = $1 AND kind_id IS NULL ORDER BY says, ordinal`, [id]);
  return rows;
}

/** Whether the run's view of the founding, or of the standing, waits for a curator on the review page. */
async function asked(id: number, says: 'founded' | 'stood'): Promise<boolean> {
  const { rows } = await pool.query(
    `SELECT 1 FROM record_period_questions q JOIN source_records s ON s.id = q.record_id
      WHERE s.experience_id = $1 AND q.says = $2 AND q.asked_at IS NOT NULL AND q.refused_at IS NULL`, [id, says]);
  return rows.length > 0;
}
/** Whether either list waits: the founding or the standing it started. */
const standingAsked = async (id: number) => (await asked(id, 'founded')) || asked(id, 'stood');

async function clear(): Promise<void> {
  await pool.query('DELETE FROM experience_curation_log WHERE experience_id = ANY($1::int[])', [PLACES]);
  await pool.query('DELETE FROM experiences WHERE id = ANY($1::int[])', [PLACES]);
  await pool.query('DELETE FROM users WHERE uuid = $1', [USER_UUID]);
}

beforeEach(async () => {
  await clear();
  let kindId: number;
  ({ id: runSource, kind_id: kindId } = (await pool.query<{ id: number; kind_id: number }>(
    "SELECT id, kind_id FROM experience_sources WHERE name = 'Art Museums'",
  )).rows[0]);
  userId = (await pool.query<{ id: number }>(
    `INSERT INTO users (uuid, display_name, role) VALUES ($1, 'A curator', 'admin') RETURNING id`, [USER_UUID],
  )).rows[0].id;
  for (const [id, name, lon, lat] of [
    [GALLERY, 'Gemäldegalerie', 13.3654, 52.5084],
    [UFFIZI, 'Uffizi Gallery', 11.2553, 43.7678],
  ] as const) {
    await pool.query(
      'INSERT INTO experiences (id, name, location) VALUES ($1, $2, ST_SetSRID(ST_MakePoint($3, $4), 4326))', [id, name, lon, lat],
    );
    await pool.query(
      `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at)
       VALUES ($1, $2, $3, $4, 'auto', NOW())`,
      [id, kindId, runSource, `Q${id}001`],
    );
  }
});

afterAll(async () => {
  await clear();
  await pool.end();
});

describe("a curator's founding is the curator's, and the next run keeps it (#3174)", () => {
  it('changes a misread founding to the curator\'s year, moves the standing it started, and a run reading the old one again keeps both', async () => {
    await runReads(GALLERY, 1930);
    expect(await lists(GALLERY)).toEqual([
      { says: 'founded', from_year: 1930, source_id: runSource, decided_by: null },
      { says: 'stood', from_year: 1930, source_id: runSource, decided_by: null },
    ]);

    expect(await setFounding(GALLERY, 1830, 1930)).toEqual({ experienceId: GALLERY });
    // The founding is the curator's; the standing it started moves with it and stays the run's: "Founded 1830", no "since 1930".
    const corrected = [
      { says: 'founded', from_year: 1830, source_id: CURATOR_SOURCE_ID, decided_by: userId },
      { says: 'stood', from_year: 1830, source_id: runSource, decided_by: null },
    ];
    expect(await lists(GALLERY)).toEqual(corrected);

    await runReads(GALLERY, 1930);
    expect(await lists(GALLERY)).toEqual(corrected);
    expect(await standingAsked(GALLERY)).toBe(false);

    const { rows: [log] } = await pool.query<{ action: string; reason: string; details: Record<string, unknown> }>(
      'SELECT action, reason_code AS reason, details FROM experience_curation_log WHERE experience_id = $1', [GALLERY]);
    expect(log).toEqual({
      action: 'edited', reason: 'place-history',
      details: { founded: { old: shown(1930), new: shown(1830) }, stoodFrom: { old: shown(1930), new: shown(1830) } },
    });
  });

  /** A start worded as an opening or not, the year left as it is, and what the read then says of the fact's start. */
  const word = (fact: 'founded' | 'stood', y: number, opening: boolean) => changeDatedFact({
    params: { id: GALLERY }, caller: caller(),
    body: {
      act: 'change', fact, seen: since({ ...shown(y), opening: !opening }), reasonCode: 'place-history',
      period: { ...(fact === 'stood' ? {} : { from: { year: y, month: null, day: null } }), ended: false, until: null, opening },
    } as DatedFactChange,
  });
  const startOf = async (fact: 'founded' | 'stood') => {
    const { facts } = await getDatedFacts({ params: { id: GALLERY }, caller: caller() } as Parameters<typeof getDatedFacts>[0]);
    const { periods, byCurator } = facts.find((one) => one.fact === fact && !one.of)!;
    return [periods[0].from!.year, periods[0].from!.opening, byCurator];
  };
  const lastLog = async () => (await pool.query<{ details: Record<string, unknown> }>(
    'SELECT details FROM experience_curation_log WHERE experience_id = $1 ORDER BY id DESC LIMIT 1', [GALLERY])).rows[0].details;

  it("keeps a curator's word on a founding and on a standing's start over the next run, and logs both sides (#3355)", async () => {
    await runReads(GALLERY, 1830, 1998, 'P1619');
    expect([await startOf('founded'), await startOf('stood')]).toEqual([[1830, true, false], [1998, true, false]]);

    await word('founded', 1830, false);
    expect(await lastLog()).toEqual({ founded: { old: { ...shown(1830), opening: true }, new: { ...shown(1830), opening: false } } });
    await word('stood', 1998, false);
    expect(await lastLog()).toEqual({ stoodFrom: { old: { ...shown(1998), opening: true }, new: { ...shown(1998), opening: false } } });

    await runReads(GALLERY, 1830, 1998, 'P1619');
    expect([await startOf('founded'), await startOf('stood')]).toEqual([[1830, false, true], [1998, false, true]]);
    expect(await standingAsked(GALLERY)).toBe(false);
  });

  it("words no standing's start while the run's view of it waits for a curator, which its write would drop unread", async () => {
    await runReads(GALLERY, 1830, 1998, 'P1619');
    await runReads(GALLERY, 1830, 1985, 'P1619');
    expect(await asked(GALLERY, 'stood')).toBe(true);
    await expect(word('stood', 1998, false)).rejects.toMatchObject({ statusCode: 409 });
    expect(await startOf('stood')).toEqual([1998, true, false]);
  });

  it('leaves a building\'s own start where it is: the Uffizi stands from 1560 whichever year its gallery was founded', async () => {
    await runReads(UFFIZI, 1765, 1560);
    await setFounding(UFFIZI, 1581, 1765);
    const kept = [
      { says: 'founded', from_year: 1581, source_id: CURATOR_SOURCE_ID, decided_by: userId },
      { says: 'stood', from_year: 1560, source_id: runSource, decided_by: null },
    ];
    expect(await lists(UFFIZI)).toEqual(kept);
    await runReads(UFFIZI, 1765, 1560);
    expect(await lists(UFFIZI)).toEqual(kept);
    expect(await standingAsked(UFFIZI)).toBe(false);
  });

  it('moves no standing a ruin would be left outside of, and the next run leaves it there too and asks nothing', async () => {
    await runReads(GALLERY, 1830);
    await inTransaction(async (client) => {
      const locked = await lockExperience(client, GALLERY);
      const ruin: SourcedPeriod = { from: year(1850), ended: true, until: year(1900), ending: null, what: null };
      expect(await writeConditions(client, locked!.lock, PLACE_RUINED, [ruin], { sourceId: CURATOR_SOURCE_ID, decidedBy: userId })).toEqual({ bridged: false });
    });
    await setFounding(GALLERY, 1930, 1830);
    const kept = [
      { says: 'founded', from_year: 1930, source_id: CURATOR_SOURCE_ID, decided_by: userId },
      { says: 'stood', from_year: 1830, source_id: runSource, decided_by: null },
    ];
    expect((await lists(GALLERY)).filter(row => row.says !== 'ruined')).toEqual(kept);

    await runReads(GALLERY, 1830);
    expect((await lists(GALLERY)).filter(row => row.says !== 'ruined')).toEqual(kept);
    expect(await standingAsked(GALLERY)).toBe(false);
  });

  it('never moves a standing a curator holds', async () => {
    await runReads(GALLERY, 1930);
    // The curator's word that it stands, which keeps its periods and makes them the curator's.
    await inTransaction(async (client) => {
      const locked = await lockExperience(client, GALLERY);
      expect(await setPlaceStanding(client, locked!.lock, { gone: false }, userId)).toBeNull();
    });
    await setFounding(GALLERY, 1830, 1930);
    expect((await lists(GALLERY))[1]).toEqual({ says: 'stood', from_year: 1930, source_id: CURATOR_SOURCE_ID, decided_by: userId });
    const { rows: [log] } = await pool.query<{ details: Record<string, unknown> }>(
      'SELECT details FROM experience_curation_log WHERE experience_id = $1', [GALLERY]);
    expect(log.details).toEqual({ founded: { old: shown(1930), new: shown(1830) } });
  });

  it('takes a founding off, and the next run that reads it again puts none back and asks nothing', async () => {
    await runReads(UFFIZI, 1560);
    await setFounding(UFFIZI, null, 1560);
    expect(await lists(UFFIZI)).toEqual([{ says: 'stood', from_year: 1560, source_id: runSource, decided_by: null }]);
    const { rows: [place] } = await pool.query<{ claims: string[] }>('SELECT curated_fields AS claims FROM experiences WHERE id = $1', [UFFIZI]);
    expect(place.claims).toEqual(['founded']);

    await runReads(UFFIZI, 1560);
    expect(await lists(UFFIZI)).toEqual([{ says: 'stood', from_year: 1560, source_id: runSource, decided_by: null }]);
    expect(await standingAsked(UFFIZI)).toBe(false);
  });

  it("settles a source's asked founding with the curator's, changed and taken off alike", async () => {
    for (const now of [1830, null]) {
      await pool.query("UPDATE experiences SET curated_fields = '{}'::varchar[] WHERE id = $1", [GALLERY]);
      await inTransaction(async (client) => {
        const locked = await lockExperience(client, GALLERY);
        await writePlacePeriods(client, locked!.lock, 'founded', [open(year(1930))], { sourceId: runSource, decidedBy: null });
      });
      await pool.query(
        `INSERT INTO record_period_questions (record_id, of_membership, says, asked_at)
         SELECT id, false, 'founded', NOW() FROM source_records WHERE experience_id = $1
         ON CONFLICT (record_id, of_membership, says) DO UPDATE SET asked_at = NOW(), refused_at = NULL, refused_by = NULL`, [GALLERY]);
      expect(await asked(GALLERY, 'founded')).toBe(true);
      await setFounding(GALLERY, now, 1930);
      expect(await asked(GALLERY, 'founded')).toBe(false);
    }
  });

  it('offers a founding on an art museum that holds none, and one a curator took off back on a place outside Art Museums', async () => {
    const offered = async () => (await getDatedFacts({ params: { id: UFFIZI }, caller: caller() })).facts.find(({ fact }) => fact === 'founded');
    expect(await offered()).toMatchObject({ periods: [], addable: true });
    await runReads(UFFIZI, 1560);
    expect(await offered()).toMatchObject({ periods: [{ from: { year: 1560 }, ended: false, until: null }], addable: false });
    await setFounding(UFFIZI, null, 1560);
    await pool.query(
      `UPDATE source_records r SET kind_id = s.kind_id, source_id = s.id FROM experience_sources s
        WHERE r.experience_id = $1 AND s.name = 'Archaeology'`, [UFFIZI]);
    expect(await offered()).toMatchObject({ periods: [], addable: true });
    await pool.query("UPDATE experiences SET curated_fields = '{}'::varchar[] WHERE id = $1", [UFFIZI]);
    expect(await offered()).toMatchObject({ periods: [], addable: false });
  });

  it('fills the founding again once the claim is gone: the claim is what keeps it off', async () => {
    await runReads(UFFIZI, 1560);
    await setFounding(UFFIZI, null, 1560, 'other');
    await pool.query("UPDATE experiences SET curated_fields = '{}'::varchar[] WHERE id = $1", [UFFIZI]);
    await runReads(UFFIZI, 1560);
    expect((await lists(UFFIZI))[0]).toEqual({ says: 'founded', from_year: 1560, source_id: runSource, decided_by: null });
  });
});
